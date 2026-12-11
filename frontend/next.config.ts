import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

/*
 * Supabase: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 * (both public, inlined into the browser bundle); server-only secrets are
 * read at runtime. See .env.example.
 */

/** Whether a URL points at this machine (the local Supabase stack). */
function isLocal(url: string | undefined): boolean {
  if (!url) return false;
  const { hostname } = new URL(url);
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

module.exports = (phase: string): NextConfig => {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  // Fail at startup, not on the first page: nothing works without them.
  // (Not for Jest, which loads this config without the env.)
  const running = [PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER].includes(phase);
  for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) {
    if (running && !process.env[name]) throw new Error(`${name} is not set: see frontend/.env.example`);
  }

  return {
    reactStrictMode: true,
    // This folder, not the repo root: Next would otherwise pick the root from
    // the lockfiles it finds (there's one in each) and warn about it.
    turbopack: { root: __dirname },
    outputFileTracingRoot: __dirname,
    images: {
      unoptimized: isDev,
      // The Supabase Storage bucket `media` (S10): only its public objects.
      remotePatterns: supabaseUrl ? [new URL(`${supabaseUrl}/storage/v1/object/public/media/**`)] : [],
      // Next 16 refuses to optimize images from local IPs (an SSRF guard).
      // Allowed only while the Supabase URL itself is local, i.e. for a local
      // `next build && next start` against the local stack; never in
      // production, where it's https://<ref>.supabase.co.
      dangerouslyAllowLocalIP: isLocal(supabaseUrl),
      // Vercel Hobby includes 5,000 transformations a month, counted on every
      // cache miss and stale hit. Storage paths are never reused (a new file
      // is a new path), so a cached size can't go stale: keep it 31 days
      // (Next 16's default is 4 hours). WebP only (the default `formats`)
      // and one quality (the default `qualities`, 75): each extra format or
      // quality multiplies the count.
      minimumCacheTTL: 2_678_400,
    },
  };
};
