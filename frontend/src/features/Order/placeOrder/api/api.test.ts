import { fakeResponse, apiError } from "@/shared/lib/testing/fakeResponse";
import { checkoutFormApi, type PlaceOrderRequest } from "./api";

const mockFetch = jest.fn();
global.fetch = mockFetch;

const order: PlaceOrderRequest = {
  items: [{ productId: "019a-borsch", quantity: 2 }],
  name: "Олена",
  email: "o@example.com",
  phone: "+380 67 123 45 67",
  shippingMethod: "pickup",
  captchaToken: "token",
  asUser: false,
};

describe("checkoutFormApi.placeOrder", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(fakeResponse(201, { data: { number: 8, subtotal: 17000 } }));
  });

  it("posts the order to the site's own route and returns the placed order", async () => {
    const placed = await checkoutFormApi.placeOrder(order);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/orders");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(order);
    expect(placed).toEqual({ number: 8, subtotal: 17000 });
  });

  it("never sends a price: the database prices the order", async () => {
    await checkoutFormApi.placeOrder(order);

    expect(mockFetch.mock.calls[0][1].body).not.toMatch(/price|amount|subtotal/);
  });

  it("throws the route's 409 with the bad lines", async () => {
    const lines = [{ field: "items.0.productId", messages: ["product is not available"] }];
    mockFetch.mockResolvedValue(fakeResponse(409, apiError(409, "PRODUCTS_UNAVAILABLE", lines)));

    await expect(checkoutFormApi.placeOrder(order)).rejects.toMatchObject({
      status: 409,
      code: "PRODUCTS_UNAVAILABLE",
      details: lines,
    });
  });
});
