import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/api/database.types";
import { publishableKey, supabaseUrl } from "./config";

/*
 * The client for public reads: settings, menus, pages, the blog. It never
 * has a session, so everyone, staff included, gets exactly what an
 * anonymous visitor gets (RLS lets staff read drafts and unavailable
 * products: those must never reach the public site through a signed-in
 * editor's browser). The same client works on the server and in the browser.
 */

let client: SupabaseClient<Database> | undefined;

export function publicClient(): SupabaseClient<Database> {
  client ??= createClient<Database>(supabaseUrl(), publishableKey(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      // Its own key: supabase-js warns about two auth clients sharing one.
      storageKey: "sb-public",
    },
  });
  return client;
}
