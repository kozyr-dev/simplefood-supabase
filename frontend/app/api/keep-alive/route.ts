import { adminClient } from "@/shared/supabase/admin";
import { publicClient } from "@/shared/supabase/public";

/*
 * A daily ping from Vercel Cron (vercel.json) so the Supabase Free project
 * isn't paused after 7 quiet days (S2). Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; without that secret set, nothing
 * gets in (an unset secret must not match "Bearer undefined").
 *
 * It also prunes the admin's audit log to 90 days (phase 8): once a day is
 * plenty, and the trigger that writes the log stays cheap.
 */

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401, headers: NO_STORE });
  }
  const { error } = await publicClient().from("site_settings").select("id").limit(1);
  if (error) console.error(`[keep-alive] select failed: ${error.code ?? "unknown"}`);
  const pruned = await adminClient().rpc("prune_audit_log");
  if (pruned.error) console.error(`[keep-alive] prune_audit_log failed: ${pruned.error.code ?? "unknown"}`);
  return new Response(null, { status: error || pruned.error ? 500 : 204, headers: NO_STORE });
}
