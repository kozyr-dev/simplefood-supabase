import "server-only";

/*
 * Server-side check of a Turnstile token (S6), for the site's own route
 * handlers; Supabase Auth checks the tokens sent with auth calls itself.
 * Fails closed: no answer from Cloudflare means refused.
 */

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5_000;

export type VerifyCaptcha = (token: unknown, ip: string) => Promise<boolean>;

export const verifyTurnstile: VerifyCaptcha = async (token, ip) => {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) throw new Error("TURNSTILE_SECRET is not set: see frontend/.env.example");
  if (typeof token !== "string" || !token || token.length > 2048) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (ip !== "local") body.set("remoteip", ip);
  try {
    const response = await fetch(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  }
};
