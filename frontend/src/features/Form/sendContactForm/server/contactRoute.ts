import type { SupabaseClient } from "@supabase/supabase-js";
import * as Yup from "yup";
import type { Database } from "@/shared/api/database.types";
import { clientIp, jsonError, noContent, readJson, validationDetails } from "@/shared/lib/http";
import type { Mailer } from "@/shared/lib/mail";
import type { VerifyCaptcha } from "@/shared/lib/turnstile/verify";
import { emailField } from "@/shared/lib/validation";
import { contactNotification } from "./contactEmail";

/*
 * POST /api/contact (S6): a message for the shop. submit_contact is
 * executable by service_role only. In order: the honeypot, Turnstile, the
 * rate limit, the fields, the RPC, then the shop's email after the response.
 */

export interface ContactDeps {
  verifyCaptcha: VerifyCaptcha;
  admin: () => SupabaseClient<Database>;
  mailer: () => Mailer;
  after: (task: () => Promise<void>) => void;
}

/** Messages per hour per IP and address: Nest's numbers (S16). */
export const CONTACT_LIMIT = 5;

const schema = Yup.object({
  name: Yup.string().trim().min(1).max(100).required(),
  email: emailField(),
  message: Yup.string().trim().min(1).max(5000).required(),
});

export async function handleContact(request: Request, deps: ContactDeps): Promise<Response> {
  const body = await readJson(request);
  if (!body || typeof body !== "object") return jsonError(400, "BAD_REQUEST", "Invalid request body");
  const { website, captchaToken, ...fields } = body as Record<string, unknown>;

  // The honeypot: always empty from people. A bot that fills it is told
  // "sent" and dropped (as Nest).
  if (typeof website === "string" && website.trim() !== "") return noContent();

  const ip = clientIp(request);
  if (!(await deps.verifyCaptcha(captchaToken, ip))) {
    return jsonError(400, "CAPTCHA_FAILED", "The captcha check failed");
  }

  let input: Yup.InferType<typeof schema>;
  try {
    input = await schema.validate(fields, { abortEarly: false });
  } catch (error) {
    if (error instanceof Yup.ValidationError)
      return jsonError(400, "BAD_REQUEST", "Validation failed", validationDetails(error));
    throw error;
  }

  const admin = deps.admin();
  const key = `contact:${ip}:${input.email.toLowerCase()}`;
  const limit = await admin.rpc("hit_rate_limit", { p_key: key, p_max: CONTACT_LIMIT, p_window: "1 hour" });
  if (limit.error) {
    console.error(`[contact] hit_rate_limit failed: ${limit.error.code ?? "unknown"}`);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "The message could not be sent");
  }
  if (limit.data !== true) return jsonError(429, "TOO_MANY_REQUESTS", "Too many messages; try again later");

  const { error } = await admin.rpc("submit_contact", {
    p_name: input.name,
    p_email: input.email,
    p_message: input.message,
  });
  if (error) {
    if (error.code === "23514") return jsonError(400, "BAD_REQUEST", "Validation failed");
    console.error(`[contact] submit_contact failed: ${error.code ?? "unknown"}`);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "The message could not be sent");
  }

  deps.after(async () => {
    await deps.mailer().notifyShop("contact-shop", contactNotification(input), input.email);
  });
  return noContent();
}
