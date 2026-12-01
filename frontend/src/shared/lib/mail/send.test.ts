/**
 * @jest-environment node
 */
import type { MailConfig } from "./config";
import { createMailer, type Logger } from "./send";
import type { MailContent, MailTransport } from "./types";

const config: MailConfig = {
  enabled: true,
  smtp: { host: "127.0.0.1", port: 54325, secure: false },
  from: "noreply@example.com",
  notifyTo: "shop@example.com",
  customerCopies: true,
};

const content: MailContent = {
  subject: "Замовлення №42 прийнято",
  text: "Борщ × 2",
  html: "<p>Борщ × 2</p>",
};

/** What an SMTP error looks like: the reply quotes the address. */
function smtpFailure(permanent: boolean): Error {
  return Object.assign(new Error("Can't send mail to <ivan@example.com>"), {
    code: permanent ? "EENVELOPE" : "ECONNECTION",
    responseCode: permanent ? 550 : undefined,
    command: permanent ? "RCPT TO" : undefined,
    response: "550 5.1.1 <ivan@example.com>: Recipient address rejected",
    permanent: permanent || undefined,
  });
}

describe("createMailer", () => {
  let sendMail: jest.Mock;
  let createTransport: jest.Mock<MailTransport, []>;
  let logger: { warn: jest.Mock; error: jest.Mock } & Logger;
  let sleep: jest.Mock<Promise<void>, [number]>;

  beforeEach(() => {
    sendMail = jest.fn().mockResolvedValue({});
    createTransport = jest.fn(() => ({ sendMail }));
    logger = { warn: jest.fn(), error: jest.fn() };
    sleep = jest.fn().mockResolvedValue(undefined);
  });

  const mailer = (overrides: Partial<Extract<MailConfig, { enabled: true }>> = {}) =>
    createMailer({ config: { ...config, ...overrides }, createTransport, logger, sleep });

  /** Every logged line, to search for personal data. */
  const logged = () => JSON.stringify([...logger.warn.mock.calls, ...logger.error.mock.calls]);

  it('notifies the shop from "SimpleFood" <MAIL_FROM>, replies to the customer', async () => {
    await mailer().notifyShop("order-shop", content, "ivan@example.com");

    expect(sendMail).toHaveBeenCalledWith({
      from: { name: "SimpleFood", address: "noreply@example.com" },
      to: "shop@example.com",
      replyTo: "ivan@example.com",
      ...content,
    });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("mails a customer only when customer copies are on", async () => {
    await mailer().mailCustomer("order-customer", "ivan@example.com", content);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "ivan@example.com" }));

    sendMail.mockClear();
    await mailer({ customerCopies: false }).mailCustomer("order-customer", "ivan@example.com", content);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("does nothing at all when mail is disabled (no transport built)", async () => {
    const disabled = createMailer({ config: { enabled: false }, createTransport, logger, sleep });
    await disabled.notifyShop("order-shop", content);
    await disabled.mailCustomer("order-customer", "ivan@example.com", content);

    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("builds the transport once, on the first email", async () => {
    const m = mailer();
    expect(createTransport).not.toHaveBeenCalled();
    await m.notifyShop("a", content);
    await m.notifyShop("b", content);
    expect(createTransport).toHaveBeenCalledTimes(1);
  });

  it("retries a temporary failure after 1 s", async () => {
    sendMail.mockRejectedValueOnce(smtpFailure(false));

    await mailer().notifyShop("order-shop", content);

    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(logger.warn).toHaveBeenCalledWith('"order-shop" not sent (attempt 1): ECONNECTION; retrying in 1 s');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("gives up after 3 attempts (waits of 1 s and 5 s) without throwing", async () => {
    sendMail.mockRejectedValue(smtpFailure(false));

    await expect(mailer().notifyShop("order-shop", content)).resolves.toBeUndefined();

    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[1_000], [5_000]]);
    expect(logger.error).toHaveBeenCalledWith('"order-shop" not sent (attempt 3): ECONNECTION');
  });

  it("doesn't retry a permanent rejection (5xx)", async () => {
    sendMail.mockRejectedValue(smtpFailure(true));

    await mailer().mailCustomer("order-customer", "ivan@example.com", content);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('"order-customer" not sent (attempt 1): EENVELOPE 550 RCPT TO');
  });

  it("never logs an address, the subject or the body", async () => {
    sendMail.mockRejectedValueOnce(smtpFailure(false)).mockRejectedValueOnce(smtpFailure(true));

    await mailer().notifyShop("order-shop", content, "olena@example.com");

    for (const value of [
      "ivan@example.com",
      "olena@example.com",
      "shop@example.com",
      "noreply@example.com",
      content.subject,
      "Борщ",
    ]) {
      expect(logged()).not.toContain(value);
    }
  });

  it('logs an error without a code as "unknown error"', async () => {
    sendMail.mockRejectedValue("connection lost");

    await mailer().notifyShop("contact-shop", content);

    expect(logger.error).toHaveBeenCalledWith('"contact-shop" not sent (attempt 3): unknown error');
  });
});
