import sharp from 'sharp';
import { badRequest } from './errors.js';

export const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
  contentType: 'image/webp';
  extension: 'webp';
}

export interface ProcessOptions {
  /** Longest edge for `inside` mode, or the square size for `cover` mode. */
  maxDimension: number;
  fit?: 'inside' | 'cover';
  quality?: number;
}

/**
 * Validates, auto-orients, resizes and re-encodes an uploaded image as WebP.
 * Re-encoding with sharp drops all metadata (EXIF incl. GPS, XMP, ICC comments),
 * so nothing from the original file leaks to other users.
 */
export async function processImage(input: Buffer, options: ProcessOptions): Promise<ProcessedImage> {
  let format: string | undefined;
  try {
    ({ format } = await sharp(input).metadata());
  } catch {
    throw badRequest('Uploaded file is not a valid image');
  }
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw badRequest('Only JPEG, PNG and WebP images are supported');
  }

  const fit = options.fit ?? 'inside';
  try {
    const { data, info } = await sharp(input, { failOn: 'error' })
      .rotate()
      .resize({
        width: options.maxDimension,
        height: options.maxDimension,
        fit,
        withoutEnlargement: fit === 'inside',
      })
      .webp({ quality: options.quality ?? 82 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, contentType: 'image/webp', extension: 'webp' };
  } catch {
    throw badRequest('Uploaded image could not be processed');
  }
}
