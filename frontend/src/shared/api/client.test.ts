import { apiError, fakeResponse } from "@/shared/lib/testing/fakeResponse";
import { ApiError, errorFromResponse, postJson } from "./client";

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe("postJson", () => {
  beforeEach(() => mockFetch.mockReset());

  it("posts JSON to the site's own route and returns the parsed body", async () => {
    mockFetch.mockResolvedValue(fakeResponse(201, { data: { number: 8 } }));

    await expect(postJson("/api/orders", { a: 1 })).resolves.toEqual({ data: { number: 8 } });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/orders");
    expect(init).toMatchObject({ method: "POST", body: '{"a":1}' });
    expect(init.headers["Content-Type"]).toBe("application/json");
  });

  it("returns undefined for a 204 without reading a body", async () => {
    mockFetch.mockResolvedValue(fakeResponse(204));

    await expect(postJson("/api/contact", {})).resolves.toBeUndefined();
  });

  it("throws an ApiError from the error envelope, with details and Retry-After", async () => {
    const details = [{ field: "items.0.productId", messages: ["product is not available"] }];
    mockFetch.mockResolvedValue(
      fakeResponse(409, apiError(409, "PRODUCTS_UNAVAILABLE", details), { "Retry-After": "60" }),
    );

    await expect(postJson("/api/orders", {})).rejects.toMatchObject({
      status: 409,
      code: "PRODUCTS_UNAVAILABLE",
      details,
      retryAfter: 60,
    });
  });

  it("turns a network failure into ApiError status 0", async () => {
    mockFetch.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await postJson("/api/orders", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});

describe("errorFromResponse", () => {
  it("names a non-JSON error by its status", async () => {
    const error = await errorFromResponse({
      ...fakeResponse(502),
      json: async () => {
        throw new SyntaxError("not JSON");
      },
    } as unknown as Response);

    expect(error).toMatchObject({ status: 502, code: "HTTP_502", details: [], retryAfter: null });
  });
});
