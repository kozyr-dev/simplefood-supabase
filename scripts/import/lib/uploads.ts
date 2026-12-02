// Media files: their Storage path, and the rewrite of `/uploads/…` links in
// content to Storage URLs (phase 6, step 5).

/** A Nest `media` row, as far as files are concerned. */
export interface SourceMedia {
  id: string;
  /** `/uploads/<file>`. */
  url: string;
  /** Strapi-style resized copies: `{ small: { url: '/uploads/small_<file>' }, … }`. */
  formats: Record<string, { url?: unknown } | null> | null;
}

/** The file name in a `/uploads/<file>` URL, or null if it isn't one. */
export function uploadFileName(url: string): string | null {
  const match = /^\/uploads\/([^/]+)$/.exec(url);
  return match?.[1] ?? null;
}

/**
 * The object key in the `media` bucket: `<media.id>.<ext>` (phase 5, step 4),
 * the extension lowercased. Never reused, so it can be cached for a year.
 */
export function mediaPath(media: Pick<SourceMedia, 'id' | 'url'>): string {
  const file = uploadFileName(media.url);
  const ext = file ? /\.([A-Za-z0-9]+)$/.exec(file)?.[1] : undefined;
  if (!ext) {
    throw new Error(`media ${media.id}: its url is not /uploads/<file>.<ext>`);
  }
  return `${media.id}.${ext.toLowerCase()}`;
}

/** The public URL of an object in the `media` bucket. */
export function storageUrl(supabaseUrl: string, path: string): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/media/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * File name → Storage path, for every original and every resized copy (a
 * link to a copy points at its original: next/image makes the sizes).
 */
export function buildUploadMap(media: SourceMedia[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of media) {
    const path = mediaPath(row);
    const urls = [row.url, ...Object.values(row.formats ?? {}).map((format) => format?.url)];
    for (const url of urls) {
      const file = typeof url === 'string' ? uploadFileName(url) : null;
      if (file) map.set(file, path);
    }
  }
  return map;
}

/**
 * `/uploads/<file>`, alone or after any origin (Strapi's
 * `http://localhost:1338`, the API's domain): up to a quote, a space, a
 * bracket, `?` or `#`.
 */
const UPLOAD_LINK = /(?:https?:\/\/[^\s"'()<>/]+)?\/uploads\/([^\s"'()<>?#/]+)/g;

function decode(file: string): string {
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

export interface Rewritten<T> {
  value: T;
  /** Linked files that aren't in the map; their links are left as they are. */
  unknown: string[];
}

/** Rewrites every upload link in a string. */
export function rewriteText(
  text: string,
  map: Map<string, string>,
  supabaseUrl: string,
): Rewritten<string> {
  const unknown: string[] = [];
  const value = text.replace(UPLOAD_LINK, (link, file: string) => {
    const path = map.get(file) ?? map.get(decode(file));
    if (path === undefined) {
      unknown.push(decode(file));
      return link;
    }
    return storageUrl(supabaseUrl, path);
  });
  return { value, unknown };
}

/** Rewrites every string inside a JSON value (objects and arrays, any depth). */
export function rewriteJson<T>(
  json: T,
  map: Map<string, string>,
  supabaseUrl: string,
): Rewritten<T> {
  const unknown: string[] = [];
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const result = rewriteText(value, map, supabaseUrl);
      unknown.push(...result.unknown);
      return result.value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  return { value: walk(json) as T, unknown };
}
