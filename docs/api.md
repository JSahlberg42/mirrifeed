# REST API Reference

mirriFeed exposes a JSON and `multipart/form-data` REST API mounted under `/api`.

- **Base path:** `/api` (same-origin with the SPA; no CORS configuration required)
- **Identifiers:** All resource IDs (`id`, `ownerId`, `catId`, `postId`, `cursor`) are serialized as **strings** representing 64-bit positive integers (`^\d{1,19}$`).
- **Timestamps:** ISO 8601 UTC strings (e.g., `2026-12-04T09:30:00.000Z`).
- **Request body limits:** JSON bodies are capped at `100 KB`; multipart image uploads are capped at `MAX_UPLOAD_MB` (default `10 MB`).

---

## Authentication

mirriFeed uses HS256-signed JWTs (`JWT_EXPIRES_IN_DAYS`, default `7` days) accepted via two mechanisms:

1. **HTTP-only cookie (browser default):** `POST /api/auth/register` and `POST /api/auth/login` set the `mirri_token` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/api`, and `Secure` when `COOKIE_SECURE=true`).
2. **Bearer token header (API clients):** Pass `Authorization: Bearer <token>` on requests. If both a Bearer header and a cookie are present, the Bearer header takes precedence.

Invalid or expired tokens are silently treated as anonymous requests on public routes and rejected with `401 Unauthorized` on protected routes.

---

## Pagination

Collection endpoints that return pages use **keyset (cursor) pagination**:

| Query param | Type | Default | Constraints |
| --- | --- | --- | --- |
| `cursor` | `string` | — | Numeric ID (`^\d{1,19}$`) from a previous response's `nextCursor` |
| `limit` | `integer` | `12` | `1` to `50` |

**Response envelope:**

```json
{
  "items": [],
  "nextCursor": "42"
}
```

- `nextCursor` is `null` when there are no more results.
- **Feed & cat gallery endpoints** (`GET /api/posts`, `GET /api/cats/:id/posts`) return items **newest first** (`id DESC`), so passing `cursor` fetches posts with `id < cursor`.
- **Comments endpoint** (`GET /api/posts/:id/comments`) returns items **oldest first** (`id ASC`), so passing `cursor` fetches comments with `id > cursor`.

---

## Rate Limiting

Rate limits emit standard [`RateLimit` draft-8 headers](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/) and are scoped per client IP (respecting `TRUST_PROXY`):

| Scope | Window | Default limit | Env variable |
| --- | --- | --- | --- |
| All `/api/*` routes (except `/api/health` and `/api/uploads`) | 1 minute | 300 requests | `RATE_LIMIT_PER_MINUTE` |
| `POST /api/auth/register` and `POST /api/auth/login` | 15 minutes | 30 requests | `AUTH_RATE_LIMIT_PER_15_MIN` |

Exceeding a limit returns `429 Too Many Requests` with `code: "rate_limited"`.

---

## Error Format

All error responses return JSON with a human-readable `error` message and a machine-readable `code`:

```json
{
  "error": "Post not found",
  "code": "not_found"
}
```

| HTTP Status | `code` | Meaning |
| --- | --- | --- |
| `400` | `bad_request` | Validation error, missing file, or invalid image |
| `401` | `unauthorized` | Missing/invalid credentials or session required |
| `403` | `forbidden` | Authenticated user does not own the target resource |
| `404` | `not_found` | Endpoint or resource does not exist |
| `409` | `conflict` | Duplicate username or email (case-insensitive) |
| `413` | `limit_file_size` | Uploaded file exceeds `MAX_UPLOAD_MB` |
| `429` | `rate_limited` | Rate limit exceeded |
| `500` | `internal_error` | Unexpected server error |

---

## Data Models

### User

```json
{
  "id": "1",
  "username": "whiskers",
  "email": "whiskers@example.com",
  "createdAt": "2026-12-01T12:00:00.000Z"
}
```

### Cat

```json
{
  "id": "7",
  "ownerId": "1",
  "ownerUsername": "whiskers",
  "name": "Mochi",
  "breed": "Domestic Shorthair",
  "bio": "Professional sunbeam inspector.",
  "avatarUrl": "/api/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.webp",
  "postCount": 4,
  "createdAt": "2026-12-01T12:05:00.000Z",
  "updatedAt": "2026-12-01T12:05:00.000Z"
}
```

### Post

```json
{
  "id": "42",
  "caption": "Peak #loaf performance",
  "imageUrl": "/api/uploads/posts/8b2f3a1c-9a0d-4f6a-8c3e-1234567890ab.webp",
  "width": 1600,
  "height": 1200,
  "createdAt": "2026-12-02T15:20:00.000Z",
  "cat": {
    "id": "7",
    "name": "Mochi",
    "avatarUrl": "/api/uploads/avatars/550e8400-e29b-41d4-a716-446655440000.webp"
  },
  "author": {
    "id": "1",
    "username": "whiskers"
  },
  "purrCount": 12,
  "commentCount": 2,
  "purred": true,
  "tags": ["blep", "loaf"]
}
```

### Comment

```json
{
  "id": "99",
  "postId": "42",
  "author": {
    "id": "2",
    "username": "tabbyfan"
  },
  "body": "10/10 form, tucked paws!",
  "createdAt": "2026-12-02T15:25:00.000Z"
}
```

---

## Health & Media

### `GET /api/health`

Liveness and database connectivity check. Runs `SELECT 1` against PostgreSQL. Not rate-limited.

- **Auth:** None
- **Response `200 OK`:**

```json
{ "status": "ok" }
```

### `GET /api/uploads/:key`

Serves uploaded images when `STORAGE_DRIVER=local` (keys follow `posts/<uuid>.webp` and `avatars/<uuid>.webp`). Responses include `Cache-Control: public, max-age=31536000, immutable`.

- **Auth:** None

---

## Authentication Endpoints

### `POST /api/auth/register`

Creates a new user account, sets the `mirri_token` HTTP-only cookie, and returns the user object and JWT.

- **Auth:** None (auth rate limit applies)
- **Content-Type:** `application/json`
- **Body:**

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `username` | `string` | Yes | Trimmed; `^[A-Za-z0-9_]{3,30}$`; unique case-insensitively |
| `email` | `string` | Yes | Valid email, trimmed & lowercased, max 254 chars; unique case-insensitively |
| `password` | `string` | Yes | 8–72 characters (bcrypt input limit) |

- **Example:**

```bash
curl -X POST http://localhost:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"whiskers","email":"whiskers@example.com","password":"supersecret"}'
```

- **Response `201 Created`:**

```json
{
  "user": {
    "id": "1",
    "username": "whiskers",
    "email": "whiskers@example.com",
    "createdAt": "2026-12-01T12:00:00.000Z"
  },
  "token": "<jwt>"
}
```

- **Errors:** `400 bad_request`, `409 conflict`, `429 rate_limited`

---

### `POST /api/auth/login`

Authenticates using either username or email (case-insensitive), sets the `mirri_token` cookie, and returns the user and JWT.

- **Auth:** None (auth rate limit applies)
- **Content-Type:** `application/json`
- **Body:**

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `login` | `string` | Yes | Username or email (1–254 chars) |
| `password` | `string` | Yes | 1–72 chars |

- **Response `200 OK`:** `{ "user": User, "token": "<jwt>" }`
- **Errors:** `400 bad_request`, `401 unauthorized`, `429 rate_limited`

---

### `POST /api/auth/logout`

Clears the `mirri_token` cookie.

- **Auth:** None
- **Response:** `204 No Content`

---

### `GET /api/auth/me`

Returns the currently authenticated user.

- **Auth:** Required
- **Response `200 OK`:** `{ "user": User }`
- **Errors:** `401 unauthorized`

---

## Cats Endpoints

### `GET /api/cats`

Lists cat profiles ordered alphabetically by name (up to 200 results).

- **Auth:** Optional (required when `mine=true`)
- **Query parameters:**

| Param | Type | Description |
| --- | --- | --- |
| `mine` | `"true" \| "false"` | When `"true"`, returns only the authenticated user's cats (requires auth) |
| `owner` | `string` | Filter by owner's username (case-insensitive, `^[A-Za-z0-9_]{3,30}$`); ignored if `mine=true` |

- **Response `200 OK`:** `{ "items": Cat[] }`
- **Errors:** `400 bad_request`, `401 unauthorized` (if `mine=true` while unauthenticated)

---

### `POST /api/cats`

Creates a new cat profile for the authenticated user.

- **Auth:** Required
- **Content-Type:** `multipart/form-data`
- **Form fields:**

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `name` | `string` | Yes | Trimmed, 1–60 characters |
| `breed` | `string` | No | Trimmed, max 60 characters (blank becomes `null`) |
| `bio` | `string` | No | Trimmed, max 500 characters (blank becomes `null`) |
| `avatar` | `file` | No | JPEG, PNG, or WebP; resized to 400×400 cover WebP, EXIF stripped |

- **Example:**

```bash
curl -X POST http://localhost:8080/api/cats \
  -H "Authorization: Bearer $TOKEN" \
  -F "name=Mochi" \
  -F "breed=Tabby" \
  -F "bio=Loves cardboard boxes" \
  -F "avatar=@mochi.jpg"
```

- **Response `201 Created`:** `{ "cat": Cat }`
- **Errors:** `400 bad_request`, `401 unauthorized`, `413 limit_file_size`

---

### `GET /api/cats/:id`

Fetches a single cat profile.

- **Auth:** None
- **Response `200 OK`:** `{ "cat": Cat }`
- **Errors:** `400 bad_request`, `404 not_found`

---

### `PATCH /api/cats/:id`

Updates an existing cat profile owned by the authenticated user.

- **Auth:** Required (owner only)
- **Content-Type:** `multipart/form-data`
- **Form fields:** All fields from `POST /api/cats` are optional, plus:

| Field | Type | Description |
| --- | --- | --- |
| `removeAvatar` | `"true" \| "false"` | When `"true"` (and no new `avatar` is uploaded), deletes the existing avatar and sets `avatarUrl` to `null` |

- **Response `200 OK`:** `{ "cat": Cat }`
- **Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `404 not_found`, `413 limit_file_size`

---

### `DELETE /api/cats/:id`

Deletes a cat profile, all of its posts (along with their comments, purrs, and tag links), and cleans up associated image files from storage.

- **Auth:** Required (owner only)
- **Response:** `204 No Content`
- **Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `404 not_found`

---

### `GET /api/cats/:id/posts`

Returns a paginated gallery of posts for a specific cat, newest first.

- **Auth:** Optional (populates `purred` boolean when authenticated)
- **Query parameters:** `cursor`, `limit` (1–50, default 12)
- **Response `200 OK`:** `{ "items": Post[], "nextCursor": string | null }`
- **Errors:** `400 bad_request`, `404 not_found`

---

## Posts Endpoints

### `GET /api/posts`

Returns the global chronological feed (newest first), optionally filtered by a tag.

- **Auth:** Optional (populates `purred` boolean when authenticated)
- **Query parameters:**

| Param | Type | Description |
| --- | --- | --- |
| `cursor` | `string` | Pagination cursor (`nextCursor` from previous page) |
| `limit` | `integer` | Page size, `1`–`50` (default `12`) |
| `tag` | `string` | Filter by tag (normalized: leading `#` stripped, lowercased, `[a-z0-9_]`, max 40 chars) |

- **Response `200 OK`:** `{ "items": Post[], "nextCursor": string | null }`
- **Errors:** `400 bad_request`

---

### `POST /api/posts`

Uploads a new cat photo post. Images are validated, auto-rotated from EXIF orientation, resized to fit within `IMAGE_MAX_DIMENSION` (default `1600` px) without enlargement, re-encoded to WebP, and stripped of all EXIF/GPS metadata.

- **Auth:** Required (must own `catId`)
- **Content-Type:** `multipart/form-data`
- **Form fields:**

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `image` | `file` | Yes | JPEG, PNG, or WebP, max `MAX_UPLOAD_MB` |
| `catId` | `string` | Yes | Numeric ID of a cat owned by the authenticated user |
| `caption` | `string` | No | Trimmed, max 2200 characters; `#hashtags` are automatically extracted |
| `tags` | `string \| string[]` | No | Comma- or space-separated tags (max 500 chars) or array of up to 20 strings; merged with caption hashtags, normalized to `[a-z0-9_]` (max 40 chars), deduplicated, capped at **10 tags per post** |

- **Example:**

```bash
curl -X POST http://localhost:8080/api/posts \
  -H "Authorization: Bearer $TOKEN" \
  -F "catId=7" \
  -F "caption=Peak #loaf performance" \
  -F "tags=blep, zoomies" \
  -F "image=@cat.jpg"
```

- **Response `201 Created`:** `{ "post": Post }`
- **Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `404 not_found`, `413 limit_file_size`

---

### `GET /api/posts/:id`

Fetches a single post by ID.

- **Auth:** Optional (populates `purred` when authenticated)
- **Response `200 OK`:** `{ "post": Post }`
- **Errors:** `400 bad_request`, `404 not_found`

---

### `DELETE /api/posts/:id`

Deletes a post owned by the authenticated user and removes its image file from storage.

- **Auth:** Required (author only)
- **Response:** `204 No Content`
- **Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `404 not_found`

---

### `POST /api/posts/:id/purr`

Toggles a "Purr" reaction for the authenticated user on a post and returns the updated state and count.

- **Auth:** Required
- **Response `200 OK`:**

```json
{
  "purred": true,
  "purrCount": 13
}
```

- **Errors:** `400 bad_request`, `401 unauthorized`, `404 not_found`

---

## Comments Endpoints

### `GET /api/posts/:id/comments`

Lists comments on a post in **chronological (oldest-first)** order.

- **Auth:** None
- **Query parameters:** `cursor`, `limit` (1–50, default 12)
- **Response `200 OK`:** `{ "items": Comment[], "nextCursor": string | null }`
- **Errors:** `400 bad_request`, `404 not_found`

---

### `POST /api/posts/:id/comments`

Adds a comment to a post.

- **Auth:** Required
- **Content-Type:** `application/json`
- **Body:**

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `body` | `string` | Yes | Trimmed, 1–1000 characters |

- **Response `201 Created`:** `{ "comment": Comment }`
- **Errors:** `400 bad_request`, `401 unauthorized`, `404 not_found`

---

### `DELETE /api/comments/:id`

Deletes a comment authored by the authenticated user.

- **Auth:** Required (author only)
- **Response:** `204 No Content`
- **Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `404 not_found`

---

## Tags Endpoints

### `GET /api/tags`

Returns the most popular tags ordered by post count descending, then alphabetically. Only tags attached to at least one post are returned.

- **Auth:** None
- **Query parameters:**

| Param | Type | Default | Constraints |
| --- | --- | --- | --- |
| `limit` | `integer` | `20` | `1` to `100` |

- **Response `200 OK`:**

```json
{
  "items": [
    { "name": "loaf", "postCount": 18 },
    { "name": "blep", "postCount": 11 }
  ]
}
```
