/** @jest-environment node */
import { CONTACT_LIMIT, handleContact, type ContactDeps } from "./contactRoute";

const body = { name: "Олена", email: "O@Example.com", message: " Привіт ", website: "", captchaToken: "token" };

function setup(overrides: Partial<ContactDeps> = {}, limitOk = true, submitError: { code: string } | null = null) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const admin = {
    rpc: jest.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "hit_rate_limit") return { data: limitOk, error: null };
      return { data: submitError ? null : { id: "c1" }, error: submitError && { ...submitError, message: "x" } };
    }),
  };
  const mail = { notifyShop: jest.fn(), mailCustomer: jest.fn() };
  const tasks: (() => Promise<void>)[] = [];
  const deps: ContactDeps = {
    verifyCaptcha: jest.fn().mockResolvedValue(true),
    admin: () => admin as never,
    mailer: () => mail,
    after: (task) => tasks.push(task),
    ...overrides,
  };
  const call = (payload: object = body) =>
    handleContact(
      new Request("http://localhost/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-vercel-forwarded-for": "203.0.113.9" },
        body: JSON.stringify(payload),
      }),
      deps,
    );
  return { call, calls, mail, tasks, deps };
}

describe("POST /api/contact", () => {
  it("stores the trimmed message (204), limited per IP and lowercased address", async () => {
    const { call, calls } = setup();

    const response = await call();

    expect(response.status).toBe(204);
    expect(calls).toEqual([
      {
        fn: "hit_rate_limit",
        args: { p_key: "contact:203.0.113.9:o@example.com", p_max: CONTACT_LIMIT, p_window: "1 hour" },
      },
      { fn: "submit_contact", args: { p_name: "Олена", p_email: "O@Example.com", p_message: "Привіт" } },
    ]);
  });

  it("drops a bot's message (filled honeypot) with a 204 and stores nothing", async () => {
    const { call, calls, deps } = setup();

    expect((await call({ ...body, website: "http://spam.example" })).status).toBe(204);
    expect(calls).toHaveLength(0);
    expect(deps.verifyCaptcha).not.toHaveBeenCalled();
  });

  it("refuses a failed captcha", async () => {
    const { call, calls } = setup({ verifyCaptcha: jest.fn().mockResolvedValue(false) });

    const response = await call();

    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("lists invalid fields (400)", async () => {
    const { call } = setup();

    const response = await call({ ...body, email: "not-an-email", message: "" });

    expect(response.status).toBe(400);
    const { error } = (await response.json()) as { error: { details: { field: string }[] } };
    expect(error.details.map((d) => d.field).sort()).toEqual(["email", "message"]);
  });

  it("answers 429 over the limit", async () => {
    const { call, calls } = setup({}, false);

    expect((await call()).status).toBe(429);
    expect(calls.map((c) => c.fn)).toEqual(["hit_rate_limit"]);
  });

  it("emails the shop after the response, replying to the sender", async () => {
    const { call, tasks, mail } = setup();

    await call();
    await Promise.all(tasks.map((task) => task()));

    expect(mail.notifyShop).toHaveBeenCalledWith("contact-shop", expect.any(Object), "O@Example.com");
  });

  it("answers 500 without details when storing fails, and sends nothing", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { call, tasks } = setup({}, true, { code: "XX000" });

    expect((await call()).status).toBe(500);
    expect(tasks).toHaveLength(0);
    spy.mockRestore();
  });
});
