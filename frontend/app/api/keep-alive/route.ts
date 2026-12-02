import { publicClient } from "@/shared/supabase/public";

/*
 * A daily ping from Vercel Cron (vercel.json) so the Supabase Free project
 * isn't paused after 7 quiet days (S2). Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; without that secret set, nothing
 * gets in (an unset secret must not match "Bearer undefined").
 */

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401, headers: NO_STORE });
  }
  const { error } = await publicClient().from("site_settings").select("id").limit(1);
  if (error) console.error(`[keep-alive] select failed: ${error.code ?? "unknown"}`);
  return new Response(null, { status: error ? 500 : 204, headers: NO_STORE });
}
