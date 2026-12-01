import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";

/*
 * The Nest API's address, chosen when the app is built (the values are
 * inlined). It goes in phase 7, when the data layer switches to Supabase:
 * - API_URL: for server-side calls; may be an internal address.
 * - NEXT_PUBLIC_API_URL: for the browser and for image URLs; must be public.
 * `next build` uses PROD_API_URL unless STAGING=1; `next dev` uses DEV_API_URL.
 *
 * Supabase: NEXT_PUBLIC_SUPABASE_URL (and, from phase 7,
 * NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY); see .env.example.
 */

/** Whether a URL points at this machine (the local Supabase stack). */
function isLocal(url: string | undefined): boolean {
  if (!url) return false;
  const { hostname } = new URL(url);
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

module.exports = (phase: string): NextConfig => {
  // `next dev` or `npm run dev`, whatever STAGING says
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  // `next build` or `npm run build`
  const isProd = phase === PHASE_PRODUCTION_BUILD && process.env.STAGING !== "1";

  const env = {
    API_URL: isProd ? process.env.PROD_API_URL : process.env.DEV_API_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || process.env.DEV_API_URL,
  };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");

  return {
    // Removed in phase 9: Vercel builds without it.
    output: "standalone",
    reactStrictMode: true,
    env,
    images: {
      unoptimized: isDev,
      remotePatterns: [
        // The Supabase Storage bucket `media` (S10): only its public objects.
        ...(supabaseUrl ? [new URL(`${supabaseUrl}/storage/v1/object/public/media/**`)] : []),
        // The Nest API's /uploads, until phase 7.
        { protocol: "http", hostname: "localhost", port: "1339" },
        { protocol: "http", hostname: "simplefood-backend" },
        { protocol: "https", hostname: "api-simplefood.kozyr.info" },
      ],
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
