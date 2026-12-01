/** One email: always a plain-text and an HTML version. */
export interface MailMessage {
  to: string;
  /** Where replies go, e.g. the customer on the shop's order notification. */
  replyTo?: string;
  /** Fixed text, at most with an order number: never user input. */
  subject: string;
  text: string;
  html: string;
}

/** What a template builds; the sender adds `to` (and `replyTo`). */
export type MailContent = Pick<MailMessage, "subject" | "text" | "html">;

/** The part of a nodemailer transporter the sender uses (a fake in tests). */
export interface MailTransport {
  sendMail(message: {
    from: { name: string; address: string };
    to: string;
    replyTo?: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
}
