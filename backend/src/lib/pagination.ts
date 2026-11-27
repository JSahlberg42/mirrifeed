import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 50;

export const paginationQuery = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,19}$/, 'cursor must be a numeric id')
    .optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/**
 * Keyset pagination helper: callers fetch `limit + 1` rows ordered by id DESC
 * (or ASC) and pass them here to compute `nextCursor`.
 */
export function paginate<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return {
    items,
    nextCursor: hasMore ? items[items.length - 1].id : null,
  };
}
