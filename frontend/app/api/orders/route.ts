import { after } from "next/server";
import { handlePlaceOrder } from "@/features/Order/placeOrder/index.server";
import { mailer } from "@/shared/lib/mail";
import { verifyTurnstile } from "@/shared/lib/turnstile/verify";
import { adminClient } from "@/shared/supabase/admin";
import { sessionUserId } from "@/shared/supabase/server";

/** Places an order (S6); the logic is in features/Order/placeOrder/server. */
export function POST(request: Request) {
  return handlePlaceOrder(request, {
    verifyCaptcha: verifyTurnstile,
    userId: sessionUserId,
    admin: adminClient,
    mailer,
    after,
  });
}
