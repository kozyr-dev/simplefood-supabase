import "server-only";
import { readMailConfig } from "./config";
import { createMailer, type Mailer } from "./send";
import { createSmtpTransport } from "./transport";

/*
 * Sending email over SMTP (Mailpit locally, Resend in production). Generic:
 * it knows nothing about orders or contacts. The emails themselves live with
 * the features that send them, behind their index.server.ts:
 * - features/Order/placeOrder: orderShopNotification, orderConfirmation
 * - features/Form/sendContactForm: contactNotification
 *
 * Server-only: it reads SMTP credentials. Usage (phase 7), inside after()
 * from next/server so the function lives until the mail is out:
 *
 *   after(() => mailer().notifyShop("order-shop", orderShopNotification(order, { registered }), order.email));
 */

export type { Mailer } from "./send";
export type { MailContent } from "./types";
export { escapeHtml, formatMoney, layout } from "./format";

let instance: Mailer | undefined;

/** The mailer from the environment, built once per server instance. */
export function mailer(): Mailer {
  if (!instance) {
    const config = readMailConfig();
    instance = createMailer({
      config,
      createTransport: () => {
        if (!config.enabled) throw new Error("unreachable: mail is disabled");
        return createSmtpTransport(config.smtp);
      },
    });
  }
  return instance;
}
