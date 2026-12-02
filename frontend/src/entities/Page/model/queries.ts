import { fetchPage } from "../api/fetchPage";

/**
 * The page's query. Its queryFn is the browser's (refetches); the server
 * render fills the cache with getPage() from index.server.ts first.
 */
export const pageQuery = (slug: string) => ({
  queryKey: ["page", slug],
  queryFn: () => fetchPage(slug),
});
