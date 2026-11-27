import type { Config } from '../config.js';
import { LocalDiskStorage } from './local.js';
import type { StorageAdapter } from './types.js';

export type { StorageAdapter } from './types.js';
export { LocalDiskStorage } from './local.js';

export function createStorage(config: Config): StorageAdapter {
  switch (config.storageDriver) {
    case 'local':
      return new LocalDiskStorage(config.uploadDir, config.publicUploadPath);
    default:
      throw new Error(`Unsupported STORAGE_DRIVER: ${String(config.storageDriver)}`);
  }
}
