// All requests are relative to the current origin (`/api/...`). In production the
// reverse proxy forwards /api to the backend host; in development Vite proxies it.

export interface User {
  id: string
  username: string
  email: string
  createdAt: string
}

export interface Cat {
  id: string
  ownerId: string
  ownerUsername: string
  name: string
  breed: string | null
  bio: string | null
  avatarUrl: string | null
  postCount: number
  createdAt: string
  updatedAt: string
}

export interface Post {
  id: string
  caption: string
  imageUrl: string
  width: number
  height: number
  createdAt: string
  cat: { id: string; name: string; avatarUrl: string | null }
  author: { id: string; username: string }
  purrCount: number
  commentCount: number
  purred: boolean
  tags: string[]
}

export interface Comment {
  id: string
  postId: string
  author: { id: string; username: string }
  body: string
  createdAt: string
}

export interface Page<T> {
  items: T[]
  nextCursor: string | null
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } }
  if (body instanceof FormData) {
    init.body = body
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { ...init.headers, 'Content-Type': 'application/json' }
  }
  const res = await fetch(`/api${path}`, init)
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(res.status, (data && typeof data.error === 'string' && data.error) || res.statusText)
  }
  return data as T
}

const qs = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

export const api = {
  me: () => request<{ user: User }>('GET', '/auth/me'),
  login: (login: string, password: string) => request<{ user: User }>('POST', '/auth/login', { login, password }),
  register: (username: string, email: string, password: string) =>
    request<{ user: User }>('POST', '/auth/register', { username, email, password }),
  logout: () => request<void>('POST', '/auth/logout'),

  feed: (opts: { cursor?: string | null; tag?: string | null } = {}) =>
    request<Page<Post>>('GET', `/posts${qs({ cursor: opts.cursor, tag: opts.tag })}`),
  post: (id: string) => request<{ post: Post }>('GET', `/posts/${encodeURIComponent(id)}`),
  createPost: (form: FormData) => request<{ post: Post }>('POST', '/posts', form),
  deletePost: (id: string) => request<void>('DELETE', `/posts/${encodeURIComponent(id)}`),
  togglePurr: (id: string) =>
    request<{ purred: boolean; purrCount: number }>('POST', `/posts/${encodeURIComponent(id)}/purr`),

  comments: (postId: string, cursor?: string | null) =>
    request<Page<Comment>>('GET', `/posts/${encodeURIComponent(postId)}/comments${qs({ cursor, limit: 50 })}`),
  addComment: (postId: string, body: string) =>
    request<{ comment: Comment }>('POST', `/posts/${encodeURIComponent(postId)}/comments`, { body }),
  deleteComment: (id: string) => request<void>('DELETE', `/comments/${encodeURIComponent(id)}`),

  myCats: () => request<{ items: Cat[] }>('GET', '/cats?mine=true'),
  cat: (id: string) => request<{ cat: Cat }>('GET', `/cats/${encodeURIComponent(id)}`),
  catPosts: (id: string, cursor?: string | null) =>
    request<Page<Post>>('GET', `/cats/${encodeURIComponent(id)}/posts${qs({ cursor })}`),
  createCat: (form: FormData) => request<{ cat: Cat }>('POST', '/cats', form),
  updateCat: (id: string, form: FormData) => request<{ cat: Cat }>('PATCH', `/cats/${encodeURIComponent(id)}`, form),
  deleteCat: (id: string) => request<void>('DELETE', `/cats/${encodeURIComponent(id)}`),

  tags: () => request<{ items: { name: string; postCount: number }[] }>('GET', '/tags'),
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')
