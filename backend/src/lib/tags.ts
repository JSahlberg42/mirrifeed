const TAG_PATTERN = /#([A-Za-z0-9_]+)/g;
export const MAX_TAGS_PER_POST = 10;

/** Normalises a single tag: strips `#`, lowercases, keeps [a-z0-9_], max 40 chars. */
export function normalizeTag(raw: string): string | null {
  const tag = raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 40);
  return tag.length > 0 ? tag : null;
}

/**
 * Collects unique tags from an explicit list (comma/space separated, `#` optional)
 * and from `#hashtags` in the caption.
 */
export function extractTags(caption: string, explicit?: string | string[]): string[] {
  const parts: string[] = [];
  const list = Array.isArray(explicit) ? explicit : explicit ? [explicit] : [];
  for (const item of list) parts.push(...item.split(/[\s,]+/));
  for (const match of caption.matchAll(TAG_PATTERN)) parts.push(match[1]);

  const seen = new Set<string>();
  for (const part of parts) {
    const tag = normalizeTag(part);
    if (tag) seen.add(tag);
    if (seen.size >= MAX_TAGS_PER_POST) break;
  }
  return [...seen];
}
