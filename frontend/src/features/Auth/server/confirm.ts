import type { EmailOtpType } from "@supabase/supabase-js";

/*
 * GET /auth/confirm: where every Auth email links (phase 2's templates:
 * `?token_hash=…&type=…&next=…`). verifyOtp spends the single-use token and
 * sets the session cookies; then the visitor goes on to `next`, or to
 * `next?link=invalid` when the link can't be verified.
 */

/** The link types the templates send. */
const TYPES = ["email", "recovery", "email_change"] as const satisfies readonly EmailOtpType[];
type LinkType = (typeof TYPES)[number];

const isLinkType = (value: string | null): value is LinkType => TYPES.includes(value as LinkType);

/**
 * `next` when it's a path on this site, otherwise null: "/account" yes;
 * "//evil.com", "/\evil.com", "https://evil.com" no. Never an open redirect.
 */
export function safePath(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (/[\u0000-\u001f]/.test(next)) return null;
  return next;
}

export type VerifyLink = (type: LinkType, tokenHash: string) => Promise<boolean>;

/** The path to redirect to after a link was opened. */
export async function confirmTarget(url: URL, verify: VerifyLink): Promise<string> {
  const next = safePath(url.searchParams.get("next")) ?? "/account";
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  if (tokenHash && isLinkType(type) && (await verify(type, tokenHash))) return next;
  return `${next}${next.includes("?") ? "&" : "?"}link=invalid`;
}
