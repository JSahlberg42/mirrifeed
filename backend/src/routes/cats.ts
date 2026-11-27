import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth.js';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { forbidden, notFound } from '../lib/errors.js';
import { processImage } from '../lib/images.js';
import { paginate, paginationQuery } from '../lib/pagination.js';
import { imageUpload } from '../lib/upload.js';
import { idParam, parse } from '../lib/validate.js';
import { CAT_SELECT, findCat, findPosts } from './queries.js';
import { serializeCat, serializePost, type CatRow } from './serializers.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length ? v : null))
    .nullable()
    .optional();

const createCatSchema = z.object({
  name: z.string().trim().min(1, 'is required').max(60),
  breed: optionalText(60),
  bio: optionalText(500),
});

const updateCatSchema = createCatSchema.partial().extend({
  removeAvatar: z.enum(['true', 'false']).optional(),
});

const listQuery = z.object({
  owner: z.string().regex(/^[A-Za-z0-9_]{3,30}$/).optional(),
  mine: z.enum(['true', 'false']).optional(),
});

export function catRoutes({ config, db, storage }: AppContext): Router {
  const router = Router();
  const upload = imageUpload('avatar', config.maxUploadBytes);

  async function saveAvatar(req: Request): Promise<string | undefined> {
    if (!req.file) return undefined;
    const image = await processImage(req.file.buffer, { maxDimension: 400, fit: 'cover' });
    const key = `avatars/${randomUUID()}.${image.extension}`;
    await storage.put(key, image.data, image.contentType);
    return key;
  }

  async function loadOwnedCat(req: Request): Promise<CatRow> {
    const { id } = parse(idParam, req.params);
    const cat = await findCat(db, id);
    if (!cat) throw notFound('Cat not found');
    if (cat.owner_id !== currentUser(req).id) throw forbidden('You can only manage your own cats');
    return cat;
  }

  router.get('/', async (req, res) => {
    const query = parse(listQuery, req.query);
    const params: unknown[] = [];
    let where = '';
    if (query.mine === 'true') {
      params.push(currentUser(req).id);
      where = 'WHERE c.owner_id = $1';
    } else if (query.owner) {
      params.push(query.owner);
      where = 'WHERE lower(u.username) = lower($1)';
    }
    const { rows } = await db.query<CatRow>(`${CAT_SELECT} ${where} ORDER BY c.name, c.id LIMIT 200`, params);
    res.json({ items: rows.map((c) => serializeCat(storage, c)) });
  });

  router.post('/', requireAuth, upload, async (req, res) => {
    const input = parse(createCatSchema, req.body);
    const avatarKey = await saveAvatar(req);
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO cats (owner_id, name, breed, bio, avatar_key) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [currentUser(req).id, input.name, input.breed ?? null, input.bio ?? null, avatarKey ?? null],
    );
    const cat = await findCat(db, rows[0].id);
    res.status(201).json({ cat: serializeCat(storage, cat!) });
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const cat = await findCat(db, id);
    if (!cat) throw notFound('Cat not found');
    res.json({ cat: serializeCat(storage, cat) });
  });

  router.patch('/:id', requireAuth, upload, async (req, res) => {
    const cat = await loadOwnedCat(req);
    const input = parse(updateCatSchema, req.body);
    const newAvatarKey = await saveAvatar(req);
    const removeAvatar = input.removeAvatar === 'true';
    const avatarKey = newAvatarKey ?? (removeAvatar ? null : cat.avatar_key);

    const { rowCount } = await db.query(
      `UPDATE cats SET name = $2, breed = $3, bio = $4, avatar_key = $5, updated_at = now()
       WHERE id = $1 AND owner_id = $6`,
      [
        cat.id,
        input.name ?? cat.name,
        input.breed !== undefined ? input.breed : cat.breed,
        input.bio !== undefined ? input.bio : cat.bio,
        avatarKey,
        cat.owner_id,
      ],
    );
    if (!rowCount) {
      // Deleted concurrently.
      if (newAvatarKey) await storage.delete(newAvatarKey);
      throw notFound('Cat not found');
    }
    if (cat.avatar_key && cat.avatar_key !== avatarKey) await storage.delete(cat.avatar_key);
    const updated = await findCat(db, cat.id);
    res.json({ cat: serializeCat(storage, updated!) });
  });

  router.delete('/:id', requireAuth, async (req, res) => {
    const cat = await loadOwnedCat(req);
    // Lock the cat row first so no post can be added (FK share lock) between collecting
    // image keys and deleting; then delete files only after the commit succeeded.
    const keys = await withTransaction(db, async (client) => {
      const locked = await client.query<{ avatar_key: string | null }>(
        'SELECT avatar_key FROM cats WHERE id = $1 AND owner_id = $2 FOR UPDATE',
        [cat.id, cat.owner_id],
      );
      if (!locked.rowCount) throw notFound('Cat not found');
      const posts = await client.query<{ image_key: string }>(
        'DELETE FROM posts WHERE cat_id = $1 RETURNING image_key',
        [cat.id],
      );
      await client.query('DELETE FROM cats WHERE id = $1', [cat.id]);
      const result = posts.rows.map((r) => r.image_key);
      if (locked.rows[0].avatar_key) result.push(locked.rows[0].avatar_key);
      return result;
    });
    await Promise.all(keys.map((key) => storage.delete(key)));
    res.status(204).end();
  });

  router.get('/:id/posts', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { cursor, limit } = parse(paginationQuery, req.query);
    if (!(await findCat(db, id))) throw notFound('Cat not found');
    const rows = await findPosts(db, { viewerId: req.user?.id, catId: id, cursor, limit: limit + 1 });
    const page = paginate(rows, limit);
    res.json({ items: page.items.map((p) => serializePost(storage, p)), nextCursor: page.nextCursor });
  });

  return router;
}
