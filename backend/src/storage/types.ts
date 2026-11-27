/**
 * Storage adapter abstraction for user-uploaded media. The local disk adapter is
 * the default; an S3-compatible adapter can be added by implementing this
 * interface and registering it in `createStorage`.
 */
export interface StorageAdapter {
  /** Persist an object under `key` (e.g. `posts/<uuid>.webp`). */
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  /** Remove an object. Must not throw if the object does not exist. */
  delete(key: string): Promise<void>;
  /** Public URL (absolute or root-relative) clients use to fetch the object. */
  publicUrl(key: string): string;
}
