import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/shared/api/database.types";
import { publishableKey, supabaseUrl } from "./config";

/**
 * The request's client, with the session from its cookies: route handlers
 * and /auth/confirm. A new one per request (the cache headers come with the
 * first cookie write only).
 */
export async function createClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies();
  return createServerClient<Database>(supabaseUrl(), publishableKey(), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // A Server Component can't write cookies; proxy.ts has already
          // refreshed the session for this request.
        }
      },
    },
  });
}

/**
 * The signed-in user's id from the request's session, verified (getClaims
 * checks the JWT), or null. Never taken from a request body.
 */
export async function sessionUserId(): Promise<string | null> {
  const { data, error } = await (await createClient()).auth.getClaims();
  if (error || !data) return null;
  return typeof data.claims.sub === "string" ? data.claims.sub : null;
}
