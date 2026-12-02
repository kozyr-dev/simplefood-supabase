import { SUPABASE_URL } from '../env';

/**
 * The public URL of an object in the `media` bucket (as the site's
 * storageUrl): each path segment encoded, the slashes kept.
 */
export function storageUrl(path: string, base: string = SUPABASE_URL): string {
  const key = path
    .replace(/^\/+/, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `${base.replace(/\/+$/, '')}/storage/v1/object/public/media/${key}`;
}
