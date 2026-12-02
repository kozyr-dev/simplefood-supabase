import { after } from "next/server";
import { handleContact } from "@/features/Form/sendContactForm/index.server";
import { mailer } from "@/shared/lib/mail";
import { verifyTurnstile } from "@/shared/lib/turnstile/verify";
import { adminClient } from "@/shared/supabase/admin";

/** A contact message (S6); the logic is in features/Form/sendContactForm/server. */
export function POST(request: Request) {
  return handleContact(request, { verifyCaptcha: verifyTurnstile, admin: adminClient, mailer, after });
}
