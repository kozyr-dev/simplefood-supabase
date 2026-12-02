/** @jest-environment node */
import { verifyTurnstile } from "./verify";

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe("verifyTurnstile", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    process.env.TURNSTILE_SECRET = "secret";
  });

  it("asks Cloudflare with the secret, the token and the visitor's IP", async () => {
    mockFetch.mockResolvedValue(Response.json({ success: true }));

    await expect(verifyTurnstile("token", "203.0.113.7")).resolves.toBe(true);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      secret: "secret",
      response: "token",
      remoteip: "203.0.113.7",
    });
  });

  it("refuses what Cloudflare refuses", async () => {
    mockFetch.mockResolvedValue(Response.json({ success: false, "error-codes": ["invalid-input-response"] }));
    await expect(verifyTurnstile("token", "local")).resolves.toBe(false);
  });

  it("fails closed: no answer, an error status, or no token", async () => {
    mockFetch.mockRejectedValueOnce(new Error("timeout"));
    await expect(verifyTurnstile("token", "local")).resolves.toBe(false);
    mockFetch.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(verifyTurnstile("token", "local")).resolves.toBe(false);
    await expect(verifyTurnstile(undefined, "local")).resolves.toBe(false);
    await expect(verifyTurnstile("", "local")).resolves.toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("throws when the secret isn't configured (a deploy mistake, not a visitor's)", async () => {
    delete process.env.TURNSTILE_SECRET;
    await expect(verifyTurnstile("token", "local")).rejects.toThrow("TURNSTILE_SECRET");
  });
});
