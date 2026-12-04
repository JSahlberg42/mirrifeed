import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { assertValidStorageKey, type StorageAdapter } from './types.js';

export interface S3StorageOptions {
  bucket: string;
  region: string;
  publicBaseUrl: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  keyPrefix?: string;
}

export interface S3CommandSender {
  send(command: PutObjectCommand | DeleteObjectCommand): Promise<unknown>;
}

/**
 * S3-compatible object storage adapter (AWS S3, Cloudflare R2, MinIO, GCS S3
 * interoperability, Garage, DigitalOcean Spaces, etc.).
 */
export class S3Storage implements StorageAdapter {
  private readonly client: S3CommandSender;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly keyPrefix?: string;

  constructor(options: S3StorageOptions, client?: S3CommandSender) {
    this.bucket = options.bucket;
    this.publicBaseUrl = options.publicBaseUrl.replace(/\/+$/, '');
    this.keyPrefix = options.keyPrefix?.replace(/^\/+|\/+$/g, '') || undefined;
    this.client =
      client ??
      new S3Client({
        region: options.region,
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.forcePathStyle ? { forcePathStyle: true } : {}),
        ...(options.accessKeyId && options.secretAccessKey
          ? {
              credentials: {
                accessKeyId: options.accessKeyId,
                secretAccessKey: options.secretAccessKey,
              },
            }
          : {}),
      });
  }

  private objectKey(key: string): string {
    assertValidStorageKey(key);
    return this.keyPrefix ? `${this.keyPrefix}/${key}` : key;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.objectKey(key),
        Body: data,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: this.objectKey(key),
        }),
      );
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return;
      throw err;
    }
  }

  publicUrl(key: string): string {
    return `${this.publicBaseUrl}/${this.objectKey(key)}`;
  }
}
