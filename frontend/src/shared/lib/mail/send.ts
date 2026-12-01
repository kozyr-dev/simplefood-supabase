import type { MailConfig } from "./config";
import type { MailContent, MailMessage, MailTransport } from "./types";

/*
 * Sending (ported from api/src/mail/services/mail.service.ts, adapted to
 * serverless). Nest queued mail in a long-lived process; on Vercel a function
 * stops when its response is sent, so the route handlers call these inside
 * `after()` from next/server, which keeps the function alive until they
 * resolve (phase 7). They never throw: a failed email never fails an order.
 *
 * Logs never contain an address, a subject or a body: SMTP replies quote
 * addresses ("550 <ivan@…>: Recipient address rejected"), so only the error
 * code, the SMTP reply code and the command are logged.
 */

/** The sender's display name; the address is MAIL_FROM. */
const SENDER_NAME = "SimpleFood";

/** The waits before the 2nd and the 3rd attempt. */
export const RETRY_DELAYS_MS = [1_000, 5_000];

interface SmtpError {
  code?: string;
  responseCode?: number;
  command?: string;
  /** nodemailer: a 5xx reply; a retry won't help. */
  permanent?: boolean;
}

function smtpError(error: unknown): SmtpError {
  return typeof error === "object" && error !== null ? (error as SmtpError) : {};
}

function describe(error: unknown): string {
  const { code, responseCode, command } = smtpError(error);
  return [code, responseCode, command].filter((part) => part !== undefined).join(" ") || "unknown error";
}

export interface Logger {
  warn(message: string): void;
  error(message: string): void;
}

export interface MailerDeps {
  config: MailConfig;
  /** Built only when mail is enabled. */
  createTransport: () => MailTransport;
  logger?: Logger;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface Mailer {
  /**
   * To the shop's inbox (MAIL_NOTIFY_TO), e.g. a new order; `replyTo` is the
   * customer, so the shop just answers. `label` names the kind of email in
   * the logs, e.g. "order-shop".
   */
  notifyShop(label: string, content: MailContent, replyTo?: string): Promise<void>;
  /**
   * To a customer, only when MAIL_CUSTOMER_COPIES=true (without a verified
   * domain the provider can't reach customers).
   */
  mailCustomer(label: string, to: string, content: MailContent): Promise<void>;
}

const consoleLogger: Logger = {
  warn: (message) => console.warn(`[mail] ${message}`),
  error: (message) => console.error(`[mail] ${message}`),
};

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createMailer({
  config,
  createTransport,
  logger = consoleLogger,
  sleep = realSleep,
}: MailerDeps): Mailer {
  if (!config.enabled) {
    const nothing = async () => {};
    return { notifyShop: nothing, mailCustomer: nothing };
  }

  let transport: MailTransport | undefined;
  const from = { name: SENDER_NAME, address: config.from };

  /** Up to 3 attempts (waits of 1 s and 5 s); never throws. */
  async function deliver(label: string, message: MailMessage): Promise<void> {
    transport ??= createTransport();
    for (let attempt = 1; ; attempt++) {
      try {
        await transport.sendMail({ from, ...message });
        return;
      } catch (error) {
        const delay = RETRY_DELAYS_MS[attempt - 1];
        const problem = `"${label}" not sent (attempt ${attempt}): ${describe(error)}`;
        if (delay === undefined || smtpError(error).permanent === true) {
          logger.error(problem);
          return;
        }
        logger.warn(`${problem}; retrying in ${delay / 1000} s`);
        await sleep(delay);
      }
    }
  }

  return {
    notifyShop: (label, content, replyTo) => deliver(label, { to: config.notifyTo, replyTo, ...content }),
    mailCustomer: async (label, to, content) => {
      if (config.customerCopies) {
        await deliver(label, { to, ...content });
      }
    },
  };
}
