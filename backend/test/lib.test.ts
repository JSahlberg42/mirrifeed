import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { processImage } from '../src/lib/images.js';
import { paginate } from '../src/lib/pagination.js';
import { extractTags, normalizeTag } from '../src/lib/tags.js';
import { LocalDiskStorage } from '../src/storage/local.js';

describe('tags', () => {
  it('normalizes tags', () => {
    expect(normalizeTag('#Loaf')).toBe('loaf');
    expect(normalizeTag('  ##blep! ')).toBe('blep');
    expect(normalizeTag('#')).toBeNull();
  });

  it('extracts unique tags from list and caption', () => {
    expect(extractTags('Such a #loaf today #Blep', 'loaf, #sleepy zoomies')).toEqual([
      'loaf',
      'sleepy',
      'zoomies',
      'blep',
    ]);
    expect(extractTags('', ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('caps the number of tags', () => {
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`).join(' ');
    expect(extractTags('', many)).toHaveLength(10);
  });
});

describe('paginate', () => {
  it('returns nextCursor only when more rows exist', () => {
    const rows = [{ id: '5' }, { id: '4' }, { id: '3' }];
    expect(paginate(rows, 2)).toEqual({ items: [{ id: '5' }, { id: '4' }], nextCursor: '4' });
    expect(paginate(rows, 3)).toEqual({ items: rows, nextCursor: null });
  });
});

describe('config', () => {
  const base = { DATABASE_URL: 'postgres://localhost/db', JWT_SECRET: 'x'.repeat(32) };

  it('applies defaults', () => {
    const config = loadConfig(base);
    expect(config.port).toBe(3000);
    expect(config.maxUploadBytes).toBe(10 * 1024 * 1024);
    expect(config.cookieSecure).toBe(false);
    expect(config.publicUploadPath).toBe('/api/uploads');
  });

  it('reads env vars', () => {
    const config = loadConfig({ ...base, PORT: '8080', MAX_UPLOAD_MB: '2', NODE_ENV: 'production', TRUST_PROXY: '1' });
    expect(config.port).toBe(8080);
    expect(config.maxUploadBytes).toBe(2 * 1024 * 1024);
    expect(config.cookieSecure).toBe(true);
    expect(config.trustProxy).toBe(1);
  });

  it('rejects missing or weak secrets', () => {
    expect(() => loadConfig({ DATABASE_URL: base.DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });
});

describe('processImage', () => {
  it('resizes, converts to webp and strips EXIF metadata', async () => {
    const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#f80' } })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'secret-owner', Make: 'CatCam' } })
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const out = await processImage(input, { maxDimension: 1600 });
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width!, meta.height!)).toBe(1600);
    expect(out.width).toBe(1600);
    expect(out.height).toBe(1067);
    expect(meta.exif).toBeUndefined();
  });

  it('rejects non-images and unsupported formats', async () => {
    await expect(processImage(Buffer.from('not an image'), { maxDimension: 100 })).rejects.toThrow(/valid image/);
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer();
    await expect(processImage(gif, { maxDimension: 100 })).rejects.toThrow(/JPEG, PNG and WebP/);
  });
});

describe('LocalDiskStorage', () => {
  it('writes, exposes and deletes files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirri-storage-'));
    const storage = new LocalDiskStorage(dir, '/api/uploads');
    await storage.put('posts/abc.webp', Buffer.from('data'), 'image/webp');
    expect(await fs.readFile(path.join(dir, 'posts/abc.webp'), 'utf8')).toBe('data');
    expect(storage.publicUrl('posts/abc.webp')).toBe('/api/uploads/posts/abc.webp');
    await storage.delete('posts/abc.webp');
    await storage.delete('posts/abc.webp');
    await expect(fs.stat(path.join(dir, 'posts/abc.webp'))).rejects.toThrow();
  });

  it('rejects path traversal keys', async () => {
    const storage = new LocalDiskStorage('/tmp/x', '/api/uploads');
    await expect(storage.put('../etc/passwd.txt', Buffer.from(''), 'text/plain')).rejects.toThrow(/Invalid/);
  });
});
