import type { Db } from '../db.js';
import type { CatRow, PostRow } from './serializers.js';

export const CAT_SELECT = `
  SELECT c.id, c.owner_id, u.username AS owner_username, c.name, c.breed, c.bio, c.avatar_key,
         c.created_at, c.updated_at,
         (SELECT count(*)::int FROM posts p WHERE p.cat_id = c.id) AS post_count
    FROM cats c
    JOIN users u ON u.id = c.owner_id`;

export async function findCat(db: Db, id: string): Promise<CatRow | undefined> {
  const { rows } = await db.query<CatRow>(`${CAT_SELECT} WHERE c.id = $1`, [id]);
  return rows[0];
}

export interface PostFilter {
  viewerId?: string;
  catId?: string;
  tag?: string;
  postId?: string;
  cursor?: string;
  limit?: number;
}

/** Fetches posts newest-first (keyset on id) with counts, tags and viewer purr state. */
export async function findPosts(db: Db, filter: PostFilter): Promise<PostRow[]> {
  const params: unknown[] = [filter.viewerId ?? null];
  const where: string[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (filter.postId) add('p.id = ?', filter.postId);
  if (filter.catId) add('p.cat_id = ?', filter.catId);
  if (filter.cursor) add('p.id < ?', filter.cursor);
  if (filter.tag) {
    add(
      'EXISTS (SELECT 1 FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND t.name = ?)',
      filter.tag,
    );
  }
  let limitSql = '';
  if (filter.limit) {
    params.push(filter.limit);
    limitSql = `LIMIT $${params.length}`;
  }

  const { rows } = await db.query<PostRow>(
    `SELECT p.id, p.caption, p.image_key, p.width, p.height, p.created_at,
            c.id AS cat_id, c.name AS cat_name, c.avatar_key AS cat_avatar_key,
            u.id AS author_id, u.username AS author_username,
            (SELECT count(*)::int FROM purrs r WHERE r.post_id = p.id) AS purr_count,
            (SELECT count(*)::int FROM comments m WHERE m.post_id = p.id) AS comment_count,
            EXISTS (SELECT 1 FROM purrs r WHERE r.post_id = p.id AND r.user_id = $1) AS purred,
            COALESCE((SELECT array_agg(t.name ORDER BY t.name)
                        FROM post_tags pt JOIN tags t ON t.id = pt.tag_id
                       WHERE pt.post_id = p.id), '{}') AS tags
       FROM posts p
       JOIN cats c ON c.id = p.cat_id
       JOIN users u ON u.id = p.author_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY p.id DESC
      ${limitSql}`,
    params,
  );
  return rows;
}
