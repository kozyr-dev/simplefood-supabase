import { pageApi } from "@/entities/Page/index.server";
import { ApiError } from "@/shared/api";
import { jsonData, jsonError } from "@/shared/lib/http";

/**
 * A published page, sanitized, for the browser's refetches (the first
 * render comes from the server). Keeps sanitize-html out of the browser
 * bundle; see entities/Page/api/api.ts.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    return jsonData(200, await pageApi.get(slug));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return jsonError(404, "NOT_FOUND", "Page not found");
    console.error(`[pages] get_page failed: ${error instanceof ApiError ? error.code : "unknown"}`);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "The page could not be loaded");
  }
}
