/**
 * Mail settings from the environment (server only, never NEXT_PUBLIC_).
 *
 * - MAIL_ENABLED: "true" to send at all. Anything else: nothing is sent
 *   (tests, previews, and option (b) of the plan's S15 addendum).
 * - SMTP_HOST, SMTP_PORT, SMTP_SECURE ("true" for implicit TLS on 465;
 *   STARTTLS on 587 otherwise), SMTP_USER, SMTP_PASSWORD (both or neither).
 *   Locally: Mailpit, 127.0.0.1:54325, no login. Production: Resend's SMTP
 *   (smtp.resend.com, user "resend", password = the API key).
 * - MAIL_FROM: the sender's address. Resend without a verified domain:
 *   onboarding@resend.dev.
 * - MAIL_NOTIFY_TO: the shop's inbox (new orders, contact messages).
 * - MAIL_CUSTOMER_COPIES: "true" to also send customers their order
 *   confirmation. Off in production while there's no verified domain:
 *   Resend's test sender only delivers to the account's own address.
 */
export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
}

export type MailConfig =
  | { enabled: false }
  | {
      enabled: true;
      smtp: SmtpSettings;
      from: string;
      notifyTo: string;
      customerCopies: boolean;
    };

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Mail is enabled (MAIL_ENABLED=true) but ${name} is not set`);
  }
  return value;
}

/** Reads and checks the settings; throws, naming the variable, if one is missing. */
export function readMailConfig(env: Env = process.env): MailConfig {
  if (env.MAIL_ENABLED !== "true") {
    return { enabled: false };
  }

  const port = Number(required(env, "SMTP_PORT"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a port number");
  }
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error("Set both SMTP_USER and SMTP_PASSWORD, or neither");
  }

  return {
    enabled: true,
    smtp: {
      host: required(env, "SMTP_HOST"),
      port,
      secure: env.SMTP_SECURE === "true",
      auth: user && pass ? { user, pass } : undefined,
    },
    from: required(env, "MAIL_FROM"),
    notifyTo: required(env, "MAIL_NOTIFY_TO"),
    customerCopies: env.MAIL_CUSTOMER_COPIES === "true",
  };
}
