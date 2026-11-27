import type { StorageAdapter } from '../storage/index.js';

export interface UserRow {
  id: string;
  username: string;
  email: string;
  created_at: Date;
}

export const serializeUser = (u: UserRow) => ({
  id: u.id,
  username: u.username,
  email: u.email,
  createdAt: u.created_at,
});

export interface CatRow {
  id: string;
  owner_id: string;
  owner_username: string;
  name: string;
  breed: string | null;
  bio: string | null;
  avatar_key: string | null;
  post_count: number;
  created_at: Date;
  updated_at: Date;
}

export const serializeCat = (storage: StorageAdapter, c: CatRow) => ({
  id: c.id,
  ownerId: c.owner_id,
  ownerUsername: c.owner_username,
  name: c.name,
  breed: c.breed,
  bio: c.bio,
  avatarUrl: c.avatar_key ? storage.publicUrl(c.avatar_key) : null,
  postCount: c.post_count,
  createdAt: c.created_at,
  updatedAt: c.updated_at,
});

export interface PostRow {
  id: string;
  caption: string;
  image_key: string;
  width: number;
  height: number;
  created_at: Date;
  cat_id: string;
  cat_name: string;
  cat_avatar_key: string | null;
  author_id: string;
  author_username: string;
  purr_count: number;
  comment_count: number;
  purred: boolean;
  tags: string[];
}

export const serializePost = (storage: StorageAdapter, p: PostRow) => ({
  id: p.id,
  caption: p.caption,
  imageUrl: storage.publicUrl(p.image_key),
  width: p.width,
  height: p.height,
  createdAt: p.created_at,
  cat: {
    id: p.cat_id,
    name: p.cat_name,
    avatarUrl: p.cat_avatar_key ? storage.publicUrl(p.cat_avatar_key) : null,
  },
  author: { id: p.author_id, username: p.author_username },
  purrCount: p.purr_count,
  commentCount: p.comment_count,
  purred: p.purred,
  tags: p.tags,
});

export interface CommentRow {
  id: string;
  post_id: string;
  user_id: string;
  username: string;
  body: string;
  created_at: Date;
}

export const serializeComment = (c: CommentRow) => ({
  id: c.id,
  postId: c.post_id,
  author: { id: c.user_id, username: c.username },
  body: c.body,
  createdAt: c.created_at,
});
