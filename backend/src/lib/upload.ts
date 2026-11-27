import multer from 'multer';
import { ALLOWED_MIME_TYPES } from './images.js';
import { badRequest } from './errors.js';

/** Single-file, in-memory multipart parser restricted to JPEG/PNG/WebP. */
export function imageUpload(fieldName: string, maxBytes: number) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 20, fieldSize: 64 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_MIME_TYPES.has(file.mimetype)) cb(null, true);
      else cb(badRequest('Only JPEG, PNG and WebP images are supported'));
    },
  }).single(fieldName);
}
