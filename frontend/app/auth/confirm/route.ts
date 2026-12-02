import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { confirmTarget } from "@/features/Auth/index.server";
import { createClient } from "@/shared/supabase/server";

/** Where Auth emails link; see features/Auth/server/confirm.ts. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const target = await confirmTarget(request.nextUrl, async (type, tokenHash) => {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    return !error;
  });
  // The session cookies set by verifyOtp go out with the redirect.
  redirect(target);
}
