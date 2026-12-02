import { ApiError, throwIfError, type Page } from "@/shared/api";
import { publicClient } from "@/shared/supabase/public";
import { toPage } from "./mappers";

/*
 * Server only (exported from index.server.ts): the mapper sanitizes with
 * sanitize-html, which, with its postcss dependency, would add ~100 KB
 * (gzipped) to the browser bundle. The browser gets pages already cleaned,
 * from the server render or GET /api/pages/[slug] (fetchPage).
 */
export const pageApi = {
  /**
   * A published page with its sections resolved (get_page: products, images
   * and categories embedded); ApiError 404 for unknown or unpublished ones.
   */
  get: async (slug: string): Promise<Page> => {
    const { data, error } = await publicClient().rpc("get_page", { p_slug: slug });
    throwIfError(error);
    if (!data) throw new ApiError(404, "NOT_FOUND", "Page not found");
    return toPage(data as unknown as Page);
  },
};
