/**
 * @jest-environment node
 */
/*
 * The real transport against the local stack's Mailpit (supabase/config.toml
 * [local_smtp] smtp_port = 54325): messages go out over SMTP and are read back
 * through Mailpit's API. The templates' output is covered by their own unit
 * tests in the feature slices. Runs only when MAILPIT_URL is set, so CI
 * (no Mailpit) skips it:
 *
 *   MAILPIT_URL=http://127.0.0.1:54324 npx jest src/shared/lib/mail/mailpit
 */
import { readMailConfig } from "./config";
import { layout } from "./format";
import { createMailer } from "./send";
import { createSmtpTransport } from "./transport";
import type { MailContent } from "./types";

const MAILPIT_URL = process.env.MAILPIT_URL;
const run = MAILPIT_URL ? describe : describe.skip;

interface MailpitAddress {
  Address: string;
}
interface MailpitMessage {
  Subject: string;
  From: MailpitAddress & { Name: string };
  To: MailpitAddress[];
  ReplyTo: MailpitAddress[];
  Text: string;
  HTML: string;
}

/** The newest message to `to` with this subject, waiting up to 5 s. */
async function received(to: string, subject: string): Promise<MailpitMessage> {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  for (let i = 0; i < 25; i++) {
    const found = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json()) as {
      messages: { ID: string }[];
    };
    if (found.messages.length > 0) {
      return (await (await fetch(`${MAILPIT_URL}/api/v1/message/${found.messages[0].ID}`)).json()) as MailpitMessage;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no email "${subject}" to ${to}`);
}

run("mail through Mailpit", () => {
  const stamp = Date.now();
  const shop = `shop-${stamp}@example.com`;
  const customer = `ivan-${stamp}@example.com`;

  const config = readMailConfig({
    MAIL_ENABLED: "true",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: process.env.MAILPIT_SMTP_PORT ?? "54325",
    MAIL_FROM: "noreply@example.com",
    MAIL_NOTIFY_TO: shop,
    MAIL_CUSTOMER_COPIES: "true",
  });
  if (!config.enabled) throw new Error("unreachable");
  const mailer = createMailer({ config, createTransport: () => createSmtpTransport(config.smtp) });

  const content = (subject: string): MailContent => ({
    subject,
    text: `${subject}\n\nБорщ × 2 = 378,00 ₴`,
    html: layout(subject, "<p>Борщ × 2 = 378,00 ₴</p>"),
  });

  it("notifies the shop from SimpleFood <MAIL_FROM>, replying to the customer", async () => {
    const subject = `Нове замовлення №${stamp % 100000}`;
    await mailer.notifyShop("order-shop", content(subject), customer);

    const mail = await received(shop, subject);
    expect(mail.From).toEqual({ Name: "SimpleFood", Address: "noreply@example.com" });
    expect(mail.To.map((a) => a.Address)).toEqual([shop]);
    expect(mail.ReplyTo.map((a) => a.Address)).toEqual([customer]);
    expect(mail.Text).toContain("Борщ × 2 = 378,00 ₴");
    expect(mail.HTML).toContain('<html lang="uk">');
    expect(mail.HTML).toContain("<p>Борщ × 2 = 378,00 ₴</p>");
  });

  it("mails a customer when customer copies are on", async () => {
    const subject = `Замовлення №${stamp % 100000} прийнято`;
    await mailer.mailCustomer("order-customer", customer, content(subject));

    const mail = await received(customer, subject);
    expect(mail.To.map((a) => a.Address)).toEqual([customer]);
    expect(mail.ReplyTo).toEqual([]);
  });
});
