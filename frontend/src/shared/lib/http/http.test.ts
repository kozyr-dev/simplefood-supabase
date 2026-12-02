/** @jest-environment node */
import { clientIp, jsonError, validationDetails } from "./index";

const request = (headers: Record<string, string>) => new Request("http://localhost/", { headers });

describe("clientIp", () => {
  it("prefers Vercel's header, then the first X-Forwarded-For hop, then 'local'", () => {
    expect(clientIp(request({ "x-vercel-forwarded-for": "198.51.100.1", "x-forwarded-for": "203.0.113.7" }))).toBe(
      "198.51.100.1",
    );
    expect(clientIp(request({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(request({}))).toBe("local");
  });
});

describe("jsonError", () => {
  it("answers in the Nest API's error shape, never cached", async () => {
    const response = jsonError(409, "PRODUCTS_UNAVAILABLE", "x", [{ field: "items.0.productId", messages: ["m"] }]);

    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: {
        status: 409,
        code: "PRODUCTS_UNAVAILABLE",
        message: "x",
        details: [{ field: "items.0.productId", messages: ["m"] }],
      },
    });
  });
});

describe("validationDetails", () => {
  it("groups the messages per field, with dotted array paths", () => {
    expect(
      validationDetails({
        message: "2 errors",
        inner: [
          { path: "items[0].quantity", message: "a" },
          { path: "items[0].quantity", message: "b" },
          { path: "phone", message: "c" },
        ],
      }),
    ).toEqual([
      { field: "items.0.quantity", messages: ["a", "b"] },
      { field: "phone", messages: ["c"] },
    ]);
  });
});
