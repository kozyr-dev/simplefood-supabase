/** @jest-environment node */
import type { PlacedOrder } from "@/entities/Order";
import { handlePlaceOrder, ORDER_LIMIT, type PlaceOrderDeps } from "./placeOrderRoute";

const placed: PlacedOrder = {
  id: "o1",
  number: 8,
  status: "new",
  shippingMethod: "delivery",
  name: "Олена",
  email: "o@example.com",
  phone: "0671234567",
  address: "Миколаїв, вул. Соборна, 1",
  comments: null,
  subtotal: 37800,
  createdAt: "2026-12-02T10:00:00Z",
  items: [{ productId: "p1", title: "Борщ", unitPrice: 18900, quantity: 2, lineTotal: 37800 }],
};

const body = {
  items: [{ productId: "p1", quantity: 2 }],
  name: " Олена ",
  email: "o@example.com",
  phone: "0671234567",
  shippingMethod: "delivery",
  address: "Миколаїв, вул. Соборна, 1",
  captchaToken: "token",
  asUser: false,
};

type RpcResult = { data: unknown; error: { message: string; code?: string; details?: string | null } | null };

function setup(overrides: Partial<PlaceOrderDeps> = {}, rpc: Record<string, RpcResult> = {}) {
  const results: Record<string, RpcResult> = {
    hit_rate_limit: { data: true, error: null },
    place_order: { data: placed, error: null },
    ...rpc,
  };
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const admin = {
    rpc: jest.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return results[fn];
    }),
  };
  const mail = { notifyShop: jest.fn(), mailCustomer: jest.fn() };
  const tasks: (() => Promise<void>)[] = [];
  const deps: PlaceOrderDeps = {
    verifyCaptcha: jest.fn().mockResolvedValue(true),
    userId: jest.fn().mockResolvedValue(null),
    admin: () => admin as never,
    mailer: () => mail,
    after: (task) => tasks.push(task),
    ...overrides,
  };
  const call = (payload: unknown = body, headers: Record<string, string> = {}) =>
    handlePlaceOrder(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof payload === "string" ? payload : JSON.stringify(payload),
      }),
      deps,
    );
  const rpcArgs = (fn: string) => calls.find((c) => c.fn === fn)?.args;
  return { call, deps, calls, rpcArgs, mail, tasks };
}

const errorOf = async (response: Response) => ((await response.json()) as { error: Record<string, unknown> }).error;

describe("POST /api/orders", () => {
  it("places a guest's order: rate-limited per IP, no user id, 201 with the order", async () => {
    const { call, rpcArgs } = setup();

    const response = await call(body, { "x-forwarded-for": "203.0.113.7, 10.0.0.1" });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: placed });
    expect(rpcArgs("hit_rate_limit")).toEqual({
      p_key: "order:ip:203.0.113.7",
      p_max: ORDER_LIMIT,
      p_window: "1 hour",
    });
    expect(rpcArgs("place_order")).toEqual({
      p_items: [{ productId: "p1", quantity: 2 }],
      p_name: "Олена",
      p_email: "o@example.com",
      p_phone: "0671234567",
      p_shipping_method: "delivery",
      p_address: "Миколаїв, вул. Соборна, 1",
    });
  });

  it("links a signed-in customer's order to the verified session, never to the body", async () => {
    const { call, rpcArgs } = setup({ userId: jest.fn().mockResolvedValue("u1") });

    await call({ ...body, asUser: true, userId: "someone-else", p_user_id: "someone-else" });

    expect(rpcArgs("hit_rate_limit")).toMatchObject({ p_key: "order:user:u1" });
    expect(rpcArgs("place_order")).toMatchObject({ p_user_id: "u1" });
  });

  it("refuses a 'signed-in' order whose session has ended (401), instead of a guest order", async () => {
    const { call, calls } = setup();

    const response = await call({ ...body, asUser: true });

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls).toHaveLength(0);
  });

  it("refuses a failed captcha before anything else", async () => {
    const { call, calls } = setup({ verifyCaptcha: jest.fn().mockResolvedValue(false) });

    const response = await call();

    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatchObject({ code: "CAPTCHA_FAILED" });
    expect(calls).toHaveLength(0);
  });

  it("answers 429 over the limit, without placing the order", async () => {
    const { call, calls } = setup({}, { hit_rate_limit: { data: false, error: null } });

    const response = await call();

    expect(response.status).toBe(429);
    expect(calls.map((c) => c.fn)).toEqual(["hit_rate_limit"]);
  });

  it("lists the invalid fields (400), as the form names them", async () => {
    const { call } = setup();

    const response = await call({ ...body, address: "", phone: "abc", items: [{ productId: "p1", quantity: 0 }] });

    expect(response.status).toBe(400);
    const fields = ((await errorOf(response)).details as { field: string }[]).map((d) => d.field).sort();
    expect(fields).toEqual(["address", "items.0.quantity", "phone"]);
  });

  it("sends no address for pickup", async () => {
    const { call, rpcArgs } = setup();

    await call({ ...body, shippingMethod: "pickup" });

    expect(rpcArgs("place_order")).not.toHaveProperty("p_address");
  });

  it("refuses a body that isn't JSON", async () => {
    const { call } = setup();
    expect((await call("{not json")).status).toBe(400);
  });

  it("maps PRODUCTS_UNAVAILABLE to 409 with the bad lines", async () => {
    const lines = [{ field: "items.0.productId", messages: ["product is not available"] }];
    const { call } = setup(
      {},
      {
        place_order: {
          data: null,
          error: { message: "PRODUCTS_UNAVAILABLE", code: "P0001", details: JSON.stringify(lines) },
        },
      },
    );

    const response = await call();

    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ code: "PRODUCTS_UNAVAILABLE", details: lines });
  });

  it.each([
    ["INVALID_ITEMS", "22023", 400],
    ["ORDER_TOO_LARGE", "22003", 400],
    ["ACCOUNT_INACTIVE", "P0001", 401],
    ['new row violates check constraint "CHK_customer_order_address"', "23514", 400],
  ])("maps %s to %i", async (message, code, status) => {
    const { call } = setup({}, { place_order: { data: null, error: { message, code, details: "x" } } });
    expect((await call()).status).toBe(status);
  });

  it("answers 500 for anything else, without the database's message", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { call } = setup(
      {},
      {
        place_order: { data: null, error: { message: "relation secret_table does not exist", code: "42P01" } },
      },
    );

    const response = await call();

    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("secret_table");
    expect(spy.mock.calls.flat().join(" ")).not.toContain("secret_table");
    spy.mockRestore();
  });

  it("emails the shop and the customer after the response, only when the order exists", async () => {
    const { call, tasks, mail } = setup({ userId: jest.fn().mockResolvedValue("u1") });

    await call({ ...body, asUser: true });
    expect(mail.notifyShop).not.toHaveBeenCalled();
    await Promise.all(tasks.map((task) => task()));

    expect(mail.notifyShop).toHaveBeenCalledWith(
      "order-shop",
      expect.objectContaining({ subject: expect.stringContaining("8") }),
      "o@example.com",
    );
    expect(mail.mailCustomer).toHaveBeenCalledWith("order-customer", "o@example.com", expect.any(Object));
  });

  it("sends no email when the order failed", async () => {
    const { call, tasks } = setup(
      {},
      { place_order: { data: null, error: { message: "INVALID_ITEMS", code: "22023" } } },
    );

    await call();

    expect(tasks).toHaveLength(0);
  });
});
