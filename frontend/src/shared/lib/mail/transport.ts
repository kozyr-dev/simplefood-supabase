import { createTransport } from "nodemailer";
import type { SmtpSettings } from "./config";
import type { MailTransport } from "./types";

/**
 * nodemailer's SMTP transport (ported from api/src/mail/services/
 * smtp-transport.ts): one connection per message, no pool (a serverless
 * function may be frozen between requests). Vercel allows outbound SMTP on
 * 587 and 465 (not 25).
 */
export function createSmtpTransport(smtp: SmtpSettings): MailTransport {
  return createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    // STARTTLS is required unless it's implicit TLS (465) or local Mailpit.
    requireTLS: !smtp.secure && smtp.auth !== undefined,
    auth: smtp.auth,
    // The defaults are minutes long; a hung server would hold the function
    // that long.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // Its debug output is the whole SMTP conversation: the login, every
    // address and the message bodies. send.ts logs failures instead.
    logger: false,
    debug: false,
  });
}
