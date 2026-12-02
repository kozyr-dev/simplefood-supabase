import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/api/database.types";
import { publishableKey, supabaseUrl } from "./config";

/**
 * The browser's client, with the signed-in user's session (in cookies, so
 * proxy.ts and the route handlers see it too). For auth calls and the
 * user's own data; public content goes through publicClient(). A singleton
 * in the browser (@supabase/ssr keeps one).
 */
export function supabase(): SupabaseClient<Database> {
  return createBrowserClient<Database>(supabaseUrl(), publishableKey());
}
