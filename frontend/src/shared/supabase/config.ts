/*
 * The project's URL and publishable key (safe in the browser: RLS protects
 * the data). Read literally from process.env so Next inlines them into the
 * browser bundle.
 */

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set: see frontend/.env.example`);
  return value;
}

/** The project URL, without a trailing slash. */
export function supabaseUrl(): string {
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, "");
}

export function publishableKey(): string {
  return required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
