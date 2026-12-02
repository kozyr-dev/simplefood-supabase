import { ApiError, errorFromResponse, type DataResponse, type Page } from "@/shared/api";

/**
 * A page from the browser: GET /api/pages/[slug], which returns it
 * sanitized (pageApi.get on the server). ApiError 404 for unknown or
 * unpublished pages.
 */
export async function fetchPage(slug: string): Promise<Page> {
  let response: Response;
  try {
    response = await fetch(`/api/pages/${encodeURIComponent(slug)}`, { headers: { Accept: "application/json" } });
  } catch (error) {
    throw new ApiError(0, "NETWORK_ERROR", (error as Error).message);
  }
  if (!response.ok) throw await errorFromResponse(response);
  return ((await response.json()) as DataResponse<Page>).data;
}
