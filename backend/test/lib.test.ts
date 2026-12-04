import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { processImage } from '../src/lib/images.js';
import { paginate } from '../src/lib/pagination.js';
import { extractTags, normalizeTag } from '../src/lib/tags.js';
import { createStorage, LocalDiskStorage, S3Storage } from '../src/storage/index.js';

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
    expect(config.storageDriver).toBe('local');
    expect(config.s3).toBeUndefined();
    expect(config.staticDir).toBeUndefined();
  });

  it('reads env vars', () => {
    const config = loadConfig({
      ...base,
      PORT: '8080',
      MAX_UPLOAD_MB: '2',
      NODE_ENV: 'production',
      TRUST_PROXY: '1',
      STATIC_DIR: './public',
    });
    expect(config.port).toBe(8080);
    expect(config.maxUploadBytes).toBe(2 * 1024 * 1024);
    expect(config.cookieSecure).toBe(true);
    expect(config.trustProxy).toBe(1);
    expect(config.staticDir).toBe(path.resolve('./public'));
  });

  it('rejects missing or weak secrets', () => {
    expect(() => loadConfig({ DATABASE_URL: base.DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('validates s3 storage configuration', () => {
    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);

    const s3Base = {
      ...base,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'my-cats',
      S3_REGION: 'auto',
      S3_PUBLIC_URL: 'https://cdn.example.com/',
      S3_ENDPOINT: 'https://acct.r2.cloudflarestorage.com',
      S3_ACCESS_KEY_ID: 'key-id',
      S3_SECRET_ACCESS_KEY: 'secret-key',
      S3_FORCE_PATH_STYLE: 'true',
      S3_KEY_PREFIX: '/media/prod/',
    };
    const config = loadConfig(s3Base);
    expect(config.storageDriver).toBe('s3');
    expect(config.s3).toEqual({
      bucket: 'my-cats',
      region: 'auto',
      publicUrl: 'https://cdn.example.com',
      endpoint: 'https://acct.r2.cloudflarestorage.com',
      accessKeyId: 'key-id',
      secretAccessKey: 'secret-key',
      forcePathStyle: true,
      keyPrefix: 'media/prod',
    });
    expect(createStorage(config)).toBeInstanceOf(S3Storage);

    // Partial static credentials are rejected.
    expect(() => loadConfig({ ...s3Base, S3_SECRET_ACCESS_KEY: '' })).toThrow(/S3_SECRET_ACCESS_KEY/);
    // Invalid key prefix is rejected.
    expect(() => loadConfig({ ...s3Base, S3_KEY_PREFIX: '../escape' })).toThrow(/S3_KEY_PREFIX/);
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

describe('S3Storage', () => {
  it('uploads, exposes public URLs and deletes objects with optional keyPrefix', async () => {
    const sent: Array<PutObjectCommand | DeleteObjectCommand> = [];
    const storage = new S3Storage(
      {
        bucket: 'cats-bucket',
        region: 'auto',
        publicBaseUrl: 'https://cdn.example.com/',
        keyPrefix: '/uploads/',
      },
      {
        async send(cmd) {
          sent.push(cmd);
          return {};
        },
      },
    );

    await storage.put('posts/abc.webp', Buffer.from('webp-bytes'), 'image/webp');
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect(sent[0].input).toMatchObject({
      Bucket: 'cats-bucket',
      Key: 'uploads/posts/abc.webp',
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    });

    expect(storage.publicUrl('posts/abc.webp')).toBe('https://cdn.example.com/uploads/posts/abc.webp');

    await storage.delete('posts/abc.webp');
    expect(sent[1]).toBeInstanceOf(DeleteObjectCommand);
    expect(sent[1].input).toEqual({ Bucket: 'cats-bucket', Key: 'uploads/posts/abc.webp' });
  });

  it('ignores 404/NoSuchKey errors on delete and rejects invalid keys', async () => {
    const storage = new S3Storage(
      { bucket: 'cats-bucket', region: 'us-east-1', publicBaseUrl: 'https://cdn.example.com' },
      {
        async send() {
          throw Object.assign(new Error('not found'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
        },
      },
    );

    await expect(storage.delete('posts/missing.webp')).resolves.toBeUndefined();
    await expect(storage.put('../escape.webp', Buffer.from('x'), 'image/webp')).rejects.toThrow(/Invalid/);
  });
});

describe('single-container SPA serving & CSP', () => {
  it('serves static assets, SPA fallback, API 404s and allows S3 image origin in CSP', async () => {
    const staticDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirri-static-'));
    try {
      await fs.mkdir(path.join(staticDir, 'assets'), { recursive: true });
      await fs.writeFile(path.join(staticDir, 'index.html'), '<!doctype html><div id="root">mirri</div>');
      await fs.writeFile(path.join(staticDir, 'favicon.svg'), '<svg/>');
      await fs.writeFile(path.join(staticDir, 'assets/app-123.js'), 'console.log("ok")');

      const config = loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgres://localhost/db',
        JWT_SECRET: 'x'.repeat(32),
        STATIC_DIR: staticDir,
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'cats',
        S3_REGION: 'auto',
        S3_PUBLIC_URL: 'https://media.example.com/bucket',
      });
      const fakeDb = { query: async () => ({ rows: [] }) } as unknown as Db;
      const app = createApp({ config, db: fakeDb, storage: createStorage(config) });

      const home = await request(app).get('/');
      expect(home.status).toBe(200);
      expect(home.text).toContain('mirri');
      expect(home.headers['cache-control']).toBe('no-cache');
      expect(home.headers['content-security-policy']).toContain('https://media.example.com');
      expect(home.headers['content-security-policy']).toContain('blob:');

      const spaRoute = await request(app).get('/cats/42');
      expect(spaRoute.status).toBe(200);
      expect(spaRoute.text).toContain('mirri');

      const asset = await request(app).get('/assets/app-123.js');
      expect(asset.status).toBe(200);
      expect(asset.headers['cache-control']).toContain('immutable');

      const missingAsset = await request(app).get('/assets/missing.js');
      expect(missingAsset.status).toBe(404);

      const apiMissing = await request(app).get('/api/does-not-exist');
      expect(apiMissing.status).toBe(404);
      expect(apiMissing.body).toEqual({ error: 'Not found', code: 'not_found' });
    } finally {
      await fs.rm(staticDir, { recursive: true, force: true });
    }
  });

  it('rate-limits /api/health', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://localhost/db',
      JWT_SECRET: 'x'.repeat(32),
      RATE_LIMIT_PER_MINUTE: '2',
    });
    const fakeDb = { query: async () => ({ rows: [] }) } as unknown as Db;
    const app = createApp({ config, db: fakeDb, storage: createStorage(config) });

    expect((await request(app).get('/api/health')).status).toBe(200);
    expect((await request(app).get('/api/health')).status).toBe(200);
    const limited = await request(app).get('/api/health');
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({ error: 'Too many requests, please slow down', code: 'rate_limited' });
  });
});
