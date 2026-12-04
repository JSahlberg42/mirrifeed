import type { Config } from '../config.js';
import { LocalDiskStorage } from './local.js';
import { S3Storage } from './s3.js';
import type { StorageAdapter } from './types.js';

export type { StorageAdapter } from './types.js';
export { LocalDiskStorage } from './local.js';
export { S3Storage } from './s3.js';

export function createStorage(config: Config): StorageAdapter {
  switch (config.storageDriver) {
    case 'local':
      return new LocalDiskStorage(config.uploadDir, config.publicUploadPath);
    case 's3':
      if (!config.s3) throw new Error('Missing S3 configuration');
      return new S3Storage({
        bucket: config.s3.bucket,
        region: config.s3.region,
        publicBaseUrl: config.s3.publicUrl,
        endpoint: config.s3.endpoint,
        accessKeyId: config.s3.accessKeyId,
        secretAccessKey: config.s3.secretAccessKey,
        forcePathStyle: config.s3.forcePathStyle,
        keyPrefix: config.s3.keyPrefix,
      });
    default:
      throw new Error(`Unsupported STORAGE_DRIVER: ${String(config.storageDriver)}`);
  }
}
