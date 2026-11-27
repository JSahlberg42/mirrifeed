import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse } from '../lib/validate.js';

const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

export function tagRoutes({ db }: AppContext): Router {
  const router = Router();

  // Most used tags, for discovery / filter chips.
  router.get('/', async (req, res) => {
    const { limit } = parse(query, req.query);
    const { rows } = await db.query<{ name: string; post_count: number }>(
      `SELECT t.name, count(pt.post_id)::int AS post_count
         FROM tags t JOIN post_tags pt ON pt.tag_id = t.id
        GROUP BY t.id
        ORDER BY post_count DESC, t.name
        LIMIT $1`,
      [limit],
    );
    res.json({ items: rows.map((r) => ({ name: r.name, postCount: r.post_count })) });
  });

  return router;
}
