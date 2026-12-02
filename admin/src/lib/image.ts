/*
 * Images are resized and re-encoded in the browser before upload (S10):
 * at most 2560 px on the long side, upright (the EXIF orientation applied),
 * and without EXIF (location, camera): drawing to a canvas keeps pixels only.
 * Storage has no image transforms on the Free plan; the site's next/image
 * makes the smaller sizes.
 */

export const MAX_SIDE = 2560;
export const MAX_BYTES = 10 * 1024 * 1024;

/** The bucket's allowed types (S10: no SVG), with the file extension each gets. */
export const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** JPEG and WebP quality when re-encoding (PNG is lossless). */
const QUALITY = 0.85;

/** The size to draw at: the original, or scaled down to fit `max` on its long side. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_SIDE,
): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const scale = max / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface PreparedImage {
  blob: Blob;
  type: string;
  extension: string;
  width: number;
  height: number;
}

/** Why a file can't be used, or null. Checked before reading it. */
export function rejectReason(file: {
  type: string;
  size: number;
}): string | null {
  if (!IMAGE_TYPES[file.type]) return 'Only JPEG, PNG or WebP images';
  if (file.size > MAX_BYTES) return 'At most 10 MB';
  return null;
}

/** Decodes, rotates upright, scales down and re-encodes in the same type. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const reason = rejectReason(file);
  if (reason) throw new Error(reason);

  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot process images');
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(
        resolve,
        file.type,
        file.type === 'image/png' ? undefined : QUALITY,
      ),
    );
    if (!blob) throw new Error('The image could not be encoded');
    return {
      blob,
      type: file.type,
      extension: IMAGE_TYPES[file.type],
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}
