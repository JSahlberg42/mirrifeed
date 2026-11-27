import fs from 'node:fs/promises';
import path from 'node:path';
import type { StorageAdapter } from './types.js';

const KEY_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/i;

export class LocalDiskStorage implements StorageAdapter {
  constructor(
    private readonly rootDir: string,
    private readonly publicBasePath: string,
  ) {}

  private resolve(key: string): string {
    if (!KEY_PATTERN.test(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const fullPath = path.resolve(this.rootDir, key);
    if (!fullPath.startsWith(path.resolve(this.rootDir) + path.sep)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return fullPath;
  }

  async put(key: string, data: Buffer, _contentType?: string): Promise<void> {
    const fullPath = this.resolve(key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    const tmpPath = `${fullPath}.tmp`;
    await fs.writeFile(tmpPath, data, { mode: 0o644 });
    await fs.rename(tmpPath, fullPath);
  }

  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  publicUrl(key: string): string {
    return `${this.publicBasePath}/${key}`;
  }
}
