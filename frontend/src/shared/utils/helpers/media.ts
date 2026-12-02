import type { Media } from "@/shared/api";

/** Size for next/image when the row has none. */
const FALLBACK = { width: 1200, height: 800 };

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
 * image). No size variants: Storage image transforms are Pro-only (S10), so
 * next/image makes the sizes; pass `sizes` on the image.
 */
export function storageImageProps(media: Media): { src: string; width: number; height: number; alt: string } {
  return {
    src: storageUrl(media.path),
    width: media.width ?? FALLBACK.width,
    height: media.height ?? FALLBACK.height,
    alt: media.alt ?? "",
  };
}
