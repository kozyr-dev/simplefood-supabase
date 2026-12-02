import { ApiError, throwIfError, type BlogPost, type BlogPostSummary, type Paginated } from "@/shared/api";
import { publicClient } from "@/shared/supabase/public";
import { paginationMeta } from "@/shared/utils/helpers/pagination";
import { toBlogPost, toBlogPostSummary, type BlogPostRow, type BlogPostSummaryRow } from "./mappers";

export interface BlogPostsQuery {
  /** A blog category's slug; all categories when left out. */
  category?: string;
  page?: number;
  pageSize?: number;
}

const SUMMARY =
  "id, slug, title, excerpt, published_at, image:media!image_id(id, path, alt, width, height), categories:blog_category(id, name, slug)";
/**
 * The category filter embeds the relation a second time, inner-joined: the
 * filter then drops posts, not the post's other categories.
 */
const SUMMARY_IN_CATEGORY = `${SUMMARY}, only:blog_category!inner(slug)`;
const FULL = `${SUMMARY}, text, updated_at, seo_title, seo_description, share:media!seo_share_image_id(id, path, alt, width, height)`;

/** Now, for "published": RLS already hides drafts from anon; the filter holds whatever the client. */
const now = () => new Date().toISOString();

export const blogApi = {
  /** Published posts, newest first, with an excerpt instead of the text (S13). */
  list: async ({ category, page = 1, pageSize = 10 }: BlogPostsQuery = {}): Promise<Paginated<BlogPostSummary>> => {
    const from = (page - 1) * pageSize;
    const query = publicClient()
      .from("blog_post")
      .select(category ? SUMMARY_IN_CATEGORY : SUMMARY, { count: "exact" })
      .not("published_at", "is", null)
      .lte("published_at", now());
    const { data, error, count } = await (category ? query.eq("only.slug", category) : query)
      .order("published_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    const rows = (data ?? []) as unknown as BlogPostSummaryRow[];
    return { data: rows.map(toBlogPostSummary), meta: paginationMeta(page, pageSize, count ?? 0) };
  },

  /** A published post; ApiError 404 for unknown, draft or scheduled ones. */
  get: async (slug: string): Promise<BlogPost> => {
    const { data, error } = await publicClient()
      .from("blog_post")
      .select(FULL)
      .not("published_at", "is", null)
      .lte("published_at", now())
      .eq("slug", slug)
      .maybeSingle();
    throwIfError(error);
    if (!data) throw new ApiError(404, "NOT_FOUND", "Post not found");
    return toBlogPost(data as unknown as BlogPostRow);
  },
};
