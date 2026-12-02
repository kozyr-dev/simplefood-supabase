/*
 * The admin's settings, inlined by Vite at build time (`VITE_*`, see
 * admin/.env.example). All public: the publishable key is safe in the
 * browser (RLS protects the data), and no secret ever goes here.
 */

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set: see admin/.env.example`);
  return value;
}

export const SUPABASE_URL = required(
  'VITE_SUPABASE_URL',
  import.meta.env.VITE_SUPABASE_URL as string | undefined,
).replace(/\/+$/, '');

export const SUPABASE_PUBLISHABLE_KEY = required(
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
);

/** Cloudflare Turnstile (locally the always-passing test key). */
export const TURNSTILE_SITE_KEY =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '';

/** The site, for "Open on the site" links; optional. */
export const SITE_URL = (
  (import.meta.env.VITE_SITE_URL as string | undefined) ?? ''
).replace(/\/+$/, '');
