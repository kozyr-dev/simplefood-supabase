import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/shared/api/database.types";
import { supabaseUrl } from "./config";

/*
 * The secret key's client (service_role: bypasses RLS). Only for the RPCs
 * that service_role alone may execute: place_order, submit_contact,
 * hit_rate_limit (S6). Never for anything a request names directly.
 */

let client: SupabaseClient<Database> | undefined;

export function adminClient(): SupabaseClient<Database> {
  if (!client) {
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!key) throw new Error("SUPABASE_SECRET_KEY is not set: see frontend/.env.example");
    client = createClient<Database>(supabaseUrl(), key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}
