import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPool, type Db } from '../src/db.js';
import { LocalDiskStorage } from '../src/storage/local.js';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const authHeader = (token: string) => ['Bearer', token].join(' ');
const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

// Integration tests need a disposable PostgreSQL database: set TEST_DATABASE_URL to run them.
describe.skipIf(!DATABASE_URL)('API (PostgreSQL)', () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  let uploadDir: string;

  const jpeg = (width = 800, height = 600) =>
    sharp({ create: { width, height, channels: 3, background: '#a67' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'CatCam' } })
      .toBuffer();

  async function register(username: string) {
    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/register')
      .send({ username, email: `${username}@example.com`, password: 'supersecret' });
    expect(res.status).toBe(201);
    return { agent, user: res.body.user, token: res.body.token as string };
  }

  async function createCat(agent: request.Agent, name = 'Mochi') {
    const res = await agent.post('/api/cats').field('name', name).field('breed', 'Tabby');
    expect(res.status).toBe(201);
    return res.body.cat;
  }

  async function createPost(agent: request.Agent, catId: string, caption = 'Hello #loaf', tags = 'blep') {
    const res = await agent
      .post('/api/posts')
      .field('catId', catId)
      .field('caption', caption)
      .field('tags', tags)
      .attach('image', await jpeg(), { filename: 'cat.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    return res.body.post;
  }

  beforeAll(async () => {
    await runner({
      databaseUrl: DATABASE_URL!,
      dir: migrationsDir,
      direction: 'up',
      migrationsTable: 'pgmigrations',
      log: () => {},
    });
    uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirri-uploads-'));
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL,
      JWT_SECRET: 'test-secret-test-secret-test-secret!',
      UPLOAD_DIR: uploadDir,
      MAX_UPLOAD_MB: '1',
      BCRYPT_ROUNDS: '4',
      AUTH_RATE_LIMIT_PER_15_MIN: '1000',
      RATE_LIMIT_PER_MINUTE: '10000',
    });
    db = createPool(config);
    app = createApp({ config, db, storage: new LocalDiskStorage(config.uploadDir, config.publicUploadPath) });
  });

  beforeEach(async () => {
    await db.query('TRUNCATE users, cats, posts, tags, post_tags, purrs, comments RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await db?.end();
    if (uploadDir) await fs.rm(uploadDir, { recursive: true, force: true });
  });

  it('reports health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  describe('auth', () => {
    it('registers, sets an HTTP-only cookie and returns the current user', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ username: 'whiskers', email: 'W@Example.com', password: 'supersecret' });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ username: 'whiskers', email: 'w@example.com' });
      expect(res.body.user.password_hash).toBeUndefined();
      const cookie = String(res.headers['set-cookie']);
      expect(cookie).toMatch(/mirri_token=/);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);

      const me = await request(app).get('/api/auth/me').set('Cookie', res.headers['set-cookie']);
      expect(me.status).toBe(200);
      expect(me.body.user.username).toBe('whiskers');

      const bearer = await request(app).get('/api/auth/me').set('Authorization', authHeader(res.body.token));
      expect(bearer.status).toBe(200);
    });

    it('rejects duplicates and invalid input', async () => {
      await register('whiskers');
      const dup = await request(app)
        .post('/api/auth/register')
        .send({ username: 'WHISKERS', email: 'other@example.com', password: 'supersecret' });
      expect(dup.status).toBe(409);
      const bad = await request(app)
        .post('/api/auth/register')
        .send({ username: 'a b', email: 'nope', password: 'x' });
      expect(bad.status).toBe(400);
    });

    it('logs in by username or email and logs out', async () => {
      await register('whiskers');
      const byName = await request(app).post('/api/auth/login').send({ login: 'Whiskers', password: 'supersecret' });
      expect(byName.status).toBe(200);
      const byEmail = await request(app)
        .post('/api/auth/login')
        .send({ login: 'whiskers@example.com', password: 'supersecret' });
      expect(byEmail.status).toBe(200);
      const wrong = await request(app).post('/api/auth/login').send({ login: 'whiskers', password: 'nope-nope' });
      expect(wrong.status).toBe(401);
      const unknown = await request(app).post('/api/auth/login').send({ login: 'ghost', password: 'nope-nope' });
      expect(unknown.status).toBe(401);

      const logout = await request(app).post('/api/auth/logout');
      expect(logout.status).toBe(204);
      expect(String(logout.headers['set-cookie'])).toMatch(/mirri_token=;/);
    });

    it('requires auth for protected routes', async () => {
      expect((await request(app).get('/api/auth/me')).status).toBe(401);
      expect((await request(app).post('/api/cats').send({ name: 'x' })).status).toBe(401);
      const tampered = await request(app).get('/api/auth/me').set('Authorization', authHeader('not.a.jwt'));
      expect(tampered.status).toBe(401);
    });
  });

  describe('cats', () => {
    it('creates, lists, updates and deletes cat profiles with avatars', async () => {
      const { agent } = await register('whiskers');
      const created = await agent
        .post('/api/cats')
        .field('name', 'Mochi')
        .field('bio', 'Professional loaf')
        .attach('avatar', await jpeg(1200, 900), { filename: 'a.jpg', contentType: 'image/jpeg' });
      expect(created.status).toBe(201);
      const cat = created.body.cat;
      expect(cat).toMatchObject({ name: 'Mochi', bio: 'Professional loaf', breed: null, ownerUsername: 'whiskers' });
      expect(cat.avatarUrl).toMatch(/^\/api\/uploads\/avatars\/[0-9a-f-]+\.webp$/);

      const avatar = await request(app).get(cat.avatarUrl);
      expect(avatar.status).toBe(200);
      const meta = await sharp(avatar.body).metadata();
      expect([meta.width, meta.height]).toEqual([400, 400]);

      const mine = await agent.get('/api/cats?mine=true');
      expect(mine.body.items).toHaveLength(1);
      const byOwner = await request(app).get('/api/cats?owner=whiskers');
      expect(byOwner.body.items).toHaveLength(1);

      const updated = await agent.patch(`/api/cats/${cat.id}`).send({ breed: 'Siamese', removeAvatar: 'true' });
      expect(updated.status).toBe(200);
      expect(updated.body.cat).toMatchObject({ name: 'Mochi', breed: 'Siamese', avatarUrl: null });
      expect((await request(app).get(cat.avatarUrl)).status).toBe(404);

      const { agent: other } = await register('intruder');
      expect((await other.patch(`/api/cats/${cat.id}`).send({ name: 'Mine' })).status).toBe(403);
      expect((await other.delete(`/api/cats/${cat.id}`)).status).toBe(403);

      const post = await createPost(agent, cat.id);
      expect((await agent.delete(`/api/cats/${cat.id}`)).status).toBe(204);
      expect((await request(app).get(`/api/cats/${cat.id}`)).status).toBe(404);
      expect((await request(app).get(`/api/posts/${post.id}`)).status).toBe(404);
      expect((await request(app).get(post.imageUrl)).status).toBe(404);
    });
  });

  describe('posts', () => {
    it('uploads a resized, EXIF-free photo with tags', async () => {
      const { agent } = await register('whiskers');
      const cat = await createCat(agent);
      const res = await agent
        .post('/api/posts')
        .field('catId', cat.id)
        .field('caption', 'Big #Loaf energy')
        .field('tags', '#blep, sleepy')
        .attach('image', await jpeg(3000, 1500), { filename: 'big.jpg', contentType: 'image/jpeg' });
      expect(res.status).toBe(201);
      const post = res.body.post;
      expect(post).toMatchObject({
        caption: 'Big #Loaf energy',
        width: 1600,
        height: 800,
        purrCount: 0,
        commentCount: 0,
        purred: false,
        cat: { id: cat.id, name: 'Mochi' },
        author: { username: 'whiskers' },
      });
      expect(post.tags).toEqual(['blep', 'loaf', 'sleepy']);

      const img = await request(app).get(post.imageUrl);
      expect(img.status).toBe(200);
      expect(img.headers['content-type']).toBe('image/webp');
      expect(img.headers['cache-control']).toMatch(/immutable/);
      expect((await sharp(img.body).metadata()).exif).toBeUndefined();
    });

    it('validates uploads', async () => {
      const { agent } = await register('whiskers');
      const cat = await createCat(agent);
      const noImage = await agent.post('/api/posts').field('catId', cat.id);
      expect(noImage.status).toBe(400);

      const gif = await agent
        .post('/api/posts')
        .field('catId', cat.id)
        .attach('image', Buffer.from('GIF89a'), { filename: 'x.gif', contentType: 'image/gif' });
      expect(gif.status).toBe(400);

      const fake = await agent
        .post('/api/posts')
        .field('catId', cat.id)
        .attach('image', Buffer.from('definitely not a jpeg'), { filename: 'x.jpg', contentType: 'image/jpeg' });
      expect(fake.status).toBe(400);

      const tooBig = await agent
        .post('/api/posts')
        .field('catId', cat.id)
        .attach('image', Buffer.alloc(1024 * 1024 + 10), { filename: 'x.jpg', contentType: 'image/jpeg' });
      expect(tooBig.status).toBe(413);

      const { agent: other } = await register('intruder');
      const foreign = await other
        .post('/api/posts')
        .field('catId', cat.id)
        .attach('image', await jpeg(), { filename: 'x.jpg', contentType: 'image/jpeg' });
      expect(foreign.status).toBe(403);
    });

    it('paginates the feed newest first and filters by tag and cat', async () => {
      const { agent } = await register('whiskers');
      const mochi = await createCat(agent, 'Mochi');
      const tofu = await createCat(agent, 'Tofu');
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) {
        const post = await createPost(agent, i % 2 ? tofu.id : mochi.id, `post ${i}`, i % 2 ? 'blep' : 'loaf');
        ids.push(post.id);
      }
      const newestFirst = [...ids].reverse();

      const page1 = await request(app).get('/api/posts?limit=2');
      expect(page1.body.items.map((p: { id: string }) => p.id)).toEqual(newestFirst.slice(0, 2));
      expect(page1.body.nextCursor).toBe(newestFirst[1]);
      const page2 = await request(app).get(`/api/posts?limit=2&cursor=${page1.body.nextCursor}`);
      expect(page2.body.items.map((p: { id: string }) => p.id)).toEqual(newestFirst.slice(2, 4));
      const page3 = await request(app).get(`/api/posts?limit=2&cursor=${page2.body.nextCursor}`);
      expect(page3.body.items.map((p: { id: string }) => p.id)).toEqual(newestFirst.slice(4));
      expect(page3.body.nextCursor).toBeNull();

      const loaf = await request(app).get('/api/posts?tag=%23Loaf');
      expect(loaf.body.items).toHaveLength(3);
      const gallery = await request(app).get(`/api/cats/${tofu.id}/posts`);
      expect(gallery.body.items).toHaveLength(2);
      expect(gallery.body.items.every((p: { cat: { id: string } }) => p.cat.id === tofu.id)).toBe(true);

      const tags = await request(app).get('/api/tags');
      expect(tags.body.items).toEqual([
        { name: 'loaf', postCount: 3 },
        { name: 'blep', postCount: 2 },
      ]);

      expect((await request(app).get('/api/posts?cursor=abc')).status).toBe(400);
      expect((await request(app).get('/api/posts?limit=500')).status).toBe(400);
    });

    it('lets only the author delete a post', async () => {
      const { agent } = await register('whiskers');
      const cat = await createCat(agent);
      const post = await createPost(agent, cat.id);
      const { agent: other } = await register('intruder');
      expect((await other.delete(`/api/posts/${post.id}`)).status).toBe(403);
      expect((await agent.delete(`/api/posts/${post.id}`)).status).toBe(204);
      expect((await request(app).get(post.imageUrl)).status).toBe(404);
    });
  });

  describe('purrs and comments', () => {
    it('toggles purrs with live counts', async () => {
      const { agent } = await register('whiskers');
      const { agent: fan } = await register('fan');
      const cat = await createCat(agent);
      const post = await createPost(agent, cat.id);

      expect((await request(app).post(`/api/posts/${post.id}/purr`)).status).toBe(401);
      expect((await fan.post(`/api/posts/${post.id}/purr`)).body).toEqual({ purred: true, purrCount: 1 });
      expect((await agent.post(`/api/posts/${post.id}/purr`)).body).toEqual({ purred: true, purrCount: 2 });
      expect((await fan.post(`/api/posts/${post.id}/purr`)).body).toEqual({ purred: false, purrCount: 1 });

      const viewed = await agent.get(`/api/posts/${post.id}`);
      expect(viewed.body.post).toMatchObject({ purred: true, purrCount: 1 });
      const anon = await request(app).get(`/api/posts/${post.id}`);
      expect(anon.body.post).toMatchObject({ purred: false, purrCount: 1 });
      expect((await fan.post('/api/posts/999999/purr')).status).toBe(404);
    });

    it('creates, lists and deletes own comments', async () => {
      const { agent } = await register('whiskers');
      const { agent: fan } = await register('fan');
      const cat = await createCat(agent);
      const post = await createPost(agent, cat.id);

      const c1 = await fan.post(`/api/posts/${post.id}/comments`).send({ body: 'So fluffy!' });
      expect(c1.status).toBe(201);
      expect(c1.body.comment).toMatchObject({ body: 'So fluffy!', author: { username: 'fan' } });
      await agent.post(`/api/posts/${post.id}/comments`).send({ body: 'Thanks!' });
      expect((await fan.post(`/api/posts/${post.id}/comments`).send({ body: '   ' })).status).toBe(400);

      const list = await request(app).get(`/api/posts/${post.id}/comments`);
      expect(list.body.items.map((c: { body: string }) => c.body)).toEqual(['So fluffy!', 'Thanks!']);
      expect((await request(app).get(`/api/posts/${post.id}`)).body.post.commentCount).toBe(2);

      expect((await agent.delete(`/api/comments/${c1.body.comment.id}`)).status).toBe(403);
      expect((await fan.delete(`/api/comments/${c1.body.comment.id}`)).status).toBe(204);
      expect((await fan.delete(`/api/comments/${c1.body.comment.id}`)).status).toBe(404);
      const after = await request(app).get(`/api/posts/${post.id}/comments`);
      expect(after.body.items).toHaveLength(1);
    });
  });

  it('returns JSON 404 for unknown API routes and upload files', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
    expect((await request(app).get('/api/uploads/posts/missing.webp')).status).toBe(404);
    expect((await request(app).get('/api/uploads/../package.json')).status).toBe(403);
  });
});
