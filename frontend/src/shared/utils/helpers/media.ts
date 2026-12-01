import type { Media } from "@/shared/api";

type Format = keyof NonNullable<Media["formats"]>;

/** Size for next/image when the API has none (only non-image files lack one). */
const FALLBACK = { width: 1200, height: 800 };

/**
 * An uploaded file's absolute URL. Always the public API address
 * (NEXT_PUBLIC_API_URL): the server and the browser must render the same
 * `src`, and browsers can't reach an internal one.
 */
export function mediaUrl(path: string): string {
  return path.startsWith("/") ? `${process.env.NEXT_PUBLIC_API_URL ?? ""}${path}` : path;
}

/**
 * Props for next/image: a smaller variant when asked for and present (the
 * original otherwise), its size, and the alt text (empty when the editor
 * gave none: a decorative image).
 */
export function imageProps(media: Media, format?: Format): { src: string; width: number; height: number; alt: string } {
  const variant = format ? media.formats?.[format] : undefined;
  const source = variant ?? media;
  return {
    src: mediaUrl(source.url),
    width: source.width ?? FALLBACK.width,
    height: source.height ?? FALLBACK.height,
    alt: media.alt ?? "",
  };
}

/** Points `/uploads/…` images in editor HTML at the API. */
export function prefixContentImages(html: string): string {
  return html.replace(/src="(\/uploads\/[^"]+)"/g, (_, path: string) => `src="${mediaUrl(path)}"`);
}

/*
 * Supabase Storage (phase 5). The helpers above serve the Nest API's media
 * and go in phase 7, when the data layer switches to Supabase and
 * MediaImage, PageSEO and the HTML fields move to these.
 */

/**
 * A media item as get_page and the `media` table give it: `path` is the
 * object's key in the public `media` bucket. No size variants: Storage
 * image transforms are Pro-only (S10), so next/image makes the sizes.
 */
export interface StorageMedia {
  id: string;
  path: string;
  alt: string | null;
  width: number | null;
  height: number | null;
}

/**
 * The public URL of an object in the `media` bucket. The same on the server
 * and in the browser (NEXT_PUBLIC_SUPABASE_URL), so rendering never
 * mismatches. Each path segment is encoded; the slashes between them stay.
 */
export function storageUrl(path: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  const key = path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  return `${base}/storage/v1/object/public/media/${key}`;
}

/**
 * Props for next/image: the original's URL and size (a fallback when
 * unknown), and the alt text (empty when the editor gave none: a decorative
 * image). Pass `sizes` on the image so next/image picks a small enough
 * width.
 */
export function storageImageProps(media: StorageMedia): { src: string; width: number; height: number; alt: string } {
  return {
    src: storageUrl(media.path),
    width: media.width ?? FALLBACK.width,
    height: media.height ?? FALLBACK.height,
    alt: media.alt ?? "",
  };
}
