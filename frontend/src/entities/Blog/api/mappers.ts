import type { BlogCategory, BlogPost, BlogPostSummary, Media } from "@/shared/api";

/** The columns of a list row (blogApi.list). */
export interface BlogPostSummaryRow {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  published_at: string;
  image: Media | null;
  categories: BlogCategory[];
}

/** A full post's columns (blogApi.get). */
export interface BlogPostRow extends BlogPostSummaryRow {
  text: string;
  updated_at: string;
  seo_title: string | null;
  seo_description: string | null;
  share: Media | null;
}

export function toBlogPostSummary(row: BlogPostSummaryRow): BlogPostSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    // Filled by the admin on save and by the import (S13).
    excerpt: row.excerpt ?? "",
    publishedAt: row.published_at,
    image: row.image,
    categories: row.categories,
  };
}

export function toBlogPost(row: BlogPostRow): BlogPost {
  return {
    ...toBlogPostSummary(row),
    text: row.text,
    updatedAt: row.updated_at,
    seo: { title: row.seo_title, description: row.seo_description, shareImage: row.share },
  };
}
