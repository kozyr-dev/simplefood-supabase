/**
 * @jest-environment node
 */
import { readMailConfig } from "./config";

const local = {
  MAIL_ENABLED: "true",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "54325",
  MAIL_FROM: "shop@example.com",
  MAIL_NOTIFY_TO: "owner@example.com",
};

describe("readMailConfig", () => {
  it('is disabled unless MAIL_ENABLED is exactly "true"', () => {
    expect(readMailConfig({})).toEqual({ enabled: false });
    expect(readMailConfig({ ...local, MAIL_ENABLED: "1" })).toEqual({ enabled: false });
  });

  it("reads a local Mailpit setup: no login, no TLS, no customer copies", () => {
    expect(readMailConfig(local)).toEqual({
      enabled: true,
      smtp: { host: "127.0.0.1", port: 54325, secure: false, auth: undefined },
      from: "shop@example.com",
      notifyTo: "owner@example.com",
      customerCopies: false,
    });
  });

  it("reads a production setup (Resend's SMTP)", () => {
    expect(
      readMailConfig({
        ...local,
        SMTP_HOST: "smtp.resend.com",
        SMTP_PORT: "465",
        SMTP_SECURE: "true",
        SMTP_USER: "resend",
        SMTP_PASSWORD: "re_secret",
        MAIL_CUSTOMER_COPIES: "true",
      }),
    ).toMatchObject({
      smtp: { host: "smtp.resend.com", port: 465, secure: true, auth: { user: "resend", pass: "re_secret" } },
      customerCopies: true,
    });
  });

  it.each(["SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "MAIL_NOTIFY_TO"])("names a missing %s", (name) => {
    expect(() => readMailConfig({ ...local, [name]: " " })).toThrow(
      `Mail is enabled (MAIL_ENABLED=true) but ${name} is not set`,
    );
  });

  it("refuses a port that isn't one, and a login without a password", () => {
    expect(() => readMailConfig({ ...local, SMTP_PORT: "smtp" })).toThrow("SMTP_PORT must be a port number");
    expect(() => readMailConfig({ ...local, SMTP_USER: "resend" })).toThrow(
      "Set both SMTP_USER and SMTP_PASSWORD, or neither",
    );
  });

  it("never puts the password in an error message", () => {
    expect(() => readMailConfig({ ...local, SMTP_PORT: "x", SMTP_PASSWORD: "re_secret" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("re_secret") }),
    );
  });
});
