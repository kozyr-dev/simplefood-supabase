import type { NextRequest } from "next/server";
import { updateSession } from "@/shared/supabase/proxy";

/** Keeps the Supabase session cookies fresh; no redirects (pages decide). */
export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything but Next's assets and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
