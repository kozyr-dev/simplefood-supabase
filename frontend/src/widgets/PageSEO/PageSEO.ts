import type { Metadata } from "next";
import { getBlogPost } from "@/entities/Blog/index.server";
import { getPage } from "@/entities/Page/index.server";
import { getSettings } from "@/entities/Settings/index.server";
import type { Media, Seo, Settings } from "@/shared/api";
import { notFoundOn404 } from "@/shared/lib/notFoundOn404";
import { storageUrl } from "@/shared/utils/helpers/media";

/**
 * Title, description and share image: the item's own SEO fields first,
 * then its title (and excerpt), then the site's defaults.
 */
function metadata(
  settings: Settings,
  seo: Seo,
  fallback: { title: string; description?: string; image?: Media | null },
): Metadata {
  const name = seo.title ?? fallback.title;
  const title = name && name !== settings.siteName ? `${name} | ${settings.siteName}` : settings.siteName;
  const description = seo.description ?? fallback.description ?? settings.seo.description ?? undefined;
  const image = seo.shareImage ?? fallback.image ?? settings.seo.shareImage;
  const images = image ? [storageUrl(image.path)] : undefined;

  return {
    title,
    description,
    openGraph: { title, description, ...(images && { images }) },
    twitter: { title, description, ...(images && { images }) },
  };
}

/** A CMS page's metadata; Next's not-found page for unknown slugs. */
export async function generatePageMetadata(slug: string): Promise<Metadata> {
  // The same cached calls as the page's own: one request each per render.
  const [settings, page] = await Promise.all([getSettings(), notFoundOn404(getPage(slug))]);
  return metadata(settings, page.seo, { title: page.title });
}

/** A blog post's metadata; Next's not-found page for unknown or unpublished posts. */
export async function generatePostMetadata(slug: string): Promise<Metadata> {
  const [settings, post] = await Promise.all([getSettings(), notFoundOn404(getBlogPost(slug))]);
  return metadata(settings, post.seo, { title: post.title, description: post.excerpt, image: post.image });
}
