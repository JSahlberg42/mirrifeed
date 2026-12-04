export const STORAGE_KEY_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/i;

export function assertValidStorageKey(key: string): void {
  if (!STORAGE_KEY_PATTERN.test(key)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
}

/**
 * Storage adapter abstraction for user-uploaded media. Built-in implementations
 * include `LocalDiskStorage` (`STORAGE_DRIVER=local`) and `S3Storage`
 * (`STORAGE_DRIVER=s3`, compatible with AWS S3, Cloudflare R2, MinIO, and GCS).
 */
export interface StorageAdapter {
  /** Persist an object under `key` (e.g. `posts/<uuid>.webp`). */
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  /** Remove an object. Must not throw if the object does not exist. */
  delete(key: string): Promise<void>;
  /** Public URL (absolute or root-relative) clients use to fetch the object. */
  publicUrl(key: string): string;
}
