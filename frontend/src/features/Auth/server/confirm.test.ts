import { confirmTarget, safePath } from "./confirm";

const url = (query: string) => new URL(`http://localhost:3000/auth/confirm?${query}`);

describe("safePath", () => {
  it.each([["/account"], ["/reset-password"], ["/account?tab=orders"]])("accepts %s", (path) => {
    expect(safePath(path)).toBe(path);
  });

  it.each([["//evil.com"], ["/\\evil.com"], ["https://evil.com"], ["evil.com"], [""], [null], ["/\nx"]])(
    "refuses %p (never an open redirect)",
    (path) => {
      expect(safePath(path)).toBeNull();
    },
  );
});

describe("confirmTarget", () => {
  it("verifies the link and goes on to `next`", async () => {
    const verify = jest.fn().mockResolvedValue(true);

    await expect(confirmTarget(url("token_hash=abc&type=recovery&next=/reset-password"), verify)).resolves.toBe(
      "/reset-password",
    );
    expect(verify).toHaveBeenCalledWith("recovery", "abc");
  });

  it("sends a failed link to `next` with ?link=invalid", async () => {
    const verify = jest.fn().mockResolvedValue(false);

    await expect(confirmTarget(url("token_hash=abc&type=email&next=/account"), verify)).resolves.toBe(
      "/account?link=invalid",
    );
  });

  it("falls back to /account for a foreign or missing `next`", async () => {
    const verify = jest.fn().mockResolvedValue(true);

    await expect(confirmTarget(url("token_hash=abc&type=email&next=//evil.com"), verify)).resolves.toBe("/account");
    await expect(confirmTarget(url("token_hash=abc&type=email_change"), verify)).resolves.toBe("/account");
  });

  it("never calls verifyOtp for an unknown type or without a token", async () => {
    const verify = jest.fn();

    await expect(confirmTarget(url("token_hash=abc&type=magiclink&next=/account"), verify)).resolves.toBe(
      "/account?link=invalid",
    );
    await expect(confirmTarget(url("type=email&next=/account"), verify)).resolves.toBe("/account?link=invalid");
    expect(verify).not.toHaveBeenCalled();
  });
});
