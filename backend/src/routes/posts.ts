import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth.js';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { processImage } from '../lib/images.js';
import { paginate, paginationQuery } from '../lib/pagination.js';
import { extractTags, normalizeTag } from '../lib/tags.js';
import { imageUpload } from '../lib/upload.js';
import { idParam, parse } from '../lib/validate.js';
import { findCat, findPosts } from './queries.js';
import { serializeComment, serializePost, type CommentRow } from './serializers.js';

const feedQuery = paginationQuery.extend({
  tag: z.string().max(60).optional(),
});

const createPostSchema = z.object({
  catId: z.string().regex(/^\d{1,19}$/, 'must be a numeric id'),
  caption: z.string().trim().max(2200).default(''),
  tags: z.union([z.string().max(500), z.array(z.string().max(60)).max(20)]).optional(),
});

const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'is required').max(1000),
});

export function postRoutes({ config, db, storage }: AppContext): Router {
  const router = Router();
  const upload = imageUpload('image', config.maxUploadBytes);

  async function getPost(id: string, viewerId?: string) {
    const [post] = await findPosts(db, { postId: id, viewerId });
    if (!post) throw notFound('Post not found');
    return post;
  }

  router.get('/', async (req, res) => {
    const query = parse(feedQuery, req.query);
    let tag: string | undefined;
    if (query.tag !== undefined) {
      tag = normalizeTag(query.tag) ?? undefined;
      if (!tag) throw badRequest('tag: invalid tag');
    }
    const rows = await findPosts(db, {
      viewerId: req.user?.id,
      tag,
      cursor: query.cursor,
      limit: query.limit + 1,
    });
    const page = paginate(rows, query.limit);
    res.json({ items: page.items.map((p) => serializePost(storage, p)), nextCursor: page.nextCursor });
  });

  router.post('/', requireAuth, upload, async (req, res) => {
    const user = currentUser(req);
    const input = parse(createPostSchema, req.body);
    if (!req.file) throw badRequest('image: is required');
    const cat = await findCat(db, input.catId);
    if (!cat) throw notFound('Cat not found');
    if (cat.owner_id !== user.id) throw forbidden('You can only post photos of your own cats');

    const image = await processImage(req.file.buffer, { maxDimension: config.imageMaxDimension });
    const key = `posts/${randomUUID()}.${image.extension}`;
    await storage.put(key, image.data, image.contentType);

    const tags = extractTags(input.caption, input.tags);
    let postId: string;
    try {
      postId = await withTransaction(db, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO posts (cat_id, author_id, image_key, width, height, caption)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [cat.id, user.id, key, image.width, image.height, input.caption],
        );
        const id = rows[0].id;
        if (tags.length) {
          await client.query(
            `INSERT INTO tags (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING`,
            [tags],
          );
          await client.query(
            `INSERT INTO post_tags (post_id, tag_id) SELECT $1, id FROM tags WHERE name = ANY($2::text[])`,
            [id, tags],
          );
        }
        return id;
      });
    } catch (err) {
      await storage.delete(key);
      // foreign_key_violation: the cat was deleted while the image was processed.
      if ((err as { code?: string }).code === '23503') throw notFound('Cat not found');
      throw err;
    }
    res.status(201).json({ post: serializePost(storage, await getPost(postId, user.id)) });
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    res.json({ post: serializePost(storage, await getPost(id, req.user?.id)) });
  });

  router.delete('/:id', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ author_id: string; image_key: string }>(
      'SELECT author_id, image_key FROM posts WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw notFound('Post not found');
    if (rows[0].author_id !== currentUser(req).id) throw forbidden('You can only delete your own posts');
    await db.query('DELETE FROM posts WHERE id = $1', [id]);
    await storage.delete(rows[0].image_key);
    res.status(204).end();
  });

  // Toggle a "Purr" reaction and return the fresh count.
  router.post('/:id/purr', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const userId = currentUser(req).id;
    const result = await withTransaction(db, async (client) => {
      const exists = await client.query('SELECT 1 FROM posts WHERE id = $1', [id]);
      if (!exists.rowCount) throw notFound('Post not found');
      const removed = await client.query('DELETE FROM purrs WHERE post_id = $1 AND user_id = $2', [id, userId]);
      if (!removed.rowCount) {
        await client.query(
          'INSERT INTO purrs (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [id, userId],
        );
      }
      const { rows } = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM purrs WHERE post_id = $1',
        [id],
      );
      return { purred: !removed.rowCount, purrCount: rows[0].count };
    });
    res.json(result);
  });

  router.get('/:id/comments', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { cursor, limit } = parse(paginationQuery, req.query);
    const exists = await db.query('SELECT 1 FROM posts WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Post not found');
    const params: unknown[] = [id, limit + 1];
    let cursorSql = '';
    if (cursor) {
      params.push(cursor);
      cursorSql = 'AND m.id > $3';
    }
    const { rows } = await db.query<CommentRow>(
      `SELECT m.id, m.post_id, m.user_id, u.username, m.body, m.created_at
         FROM comments m JOIN users u ON u.id = m.user_id
        WHERE m.post_id = $1 ${cursorSql}
        ORDER BY m.id ASC
        LIMIT $2`,
      params,
    );
    const page = paginate(rows, limit);
    res.json({ items: page.items.map(serializeComment), nextCursor: page.nextCursor });
  });

  router.post('/:id/comments', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { body } = parse(createCommentSchema, req.body);
    const user = currentUser(req);
    const exists = await db.query('SELECT 1 FROM posts WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Post not found');
    const { rows } = await db.query<CommentRow>(
      `INSERT INTO comments (post_id, user_id, body) VALUES ($1, $2, $3)
       RETURNING id, post_id, user_id, $4::text AS username, body, created_at`,
      [id, user.id, body, user.username],
    );
    res.status(201).json({ comment: serializeComment(rows[0]) });
  });

  return router;
}
