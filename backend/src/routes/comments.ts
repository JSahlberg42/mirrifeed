import { Router } from 'express';
import { currentUser, requireAuth } from '../auth.js';
import type { AppContext } from '../context.js';
import { forbidden, notFound } from '../lib/errors.js';
import { idParam, parse } from '../lib/validate.js';

export function commentRoutes({ db }: AppContext): Router {
  const router = Router();

  router.delete('/:id', requireAuth, async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ user_id: string }>('SELECT user_id FROM comments WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Comment not found');
    if (rows[0].user_id !== currentUser(req).id) throw forbidden('You can only delete your own comments');
    await db.query('DELETE FROM comments WHERE id = $1', [id]);
    res.status(204).end();
  });

  return router;
}
