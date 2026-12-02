import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/shared/api/database.types";
import { publishableKey, supabaseUrl } from "./config";

/**
 * Refreshes an expired session before the request reaches a page or a
 * route handler (Server Components can't write cookies). Called from
 * frontend/proxy.ts. Nothing may run between creating the client and
 * getClaims(), and the response built in setAll must be the one returned:
 * it carries the new cookies and the no-cache headers.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const client = createServerClient<Database>(supabaseUrl(), publishableKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Cache-Control, Expires, Pragma: a CDN must never cache a Set-Cookie.
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  await client.auth.getClaims();
  return response;
}
