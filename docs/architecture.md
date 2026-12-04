# Architecture & Design

mirriFeed is designed to be lightweight, self-hostable, privacy-conscious, and simple to operate. This document describes its high-level architecture, database model, media pipeline, storage abstraction, and security design.

---

## System Overview

```mermaid
flowchart LR
    Browser["Browser (React SPA)"]
    Proxy["Reverse Proxy (Nginx / Caddy / Traefik)<br/>TLS + Static SPA + /api/* proxy"]
    API["Backend API<br/>Node.js + Express 5 + sharp"]
    DB[("PostgreSQL 14+")]
    Storage[("Media Storage<br/>Local Disk or S3 Adapter")]

    Browser -- "HTTPS (same origin)" --> Proxy
    Proxy -- "GET / , /assets/*" --> Proxy
    Proxy -- "HTTP /api/*" --> API
    API -- "pg Pool (SQL)" --> DB
    API -- "StorageAdapter" --> Storage
```

### Same-Origin Architecture

The React SPA (`frontend/`) **only ever calls relative `/api/...` URLs** (`frontend/src/api.ts`).
- **Reverse-proxy mode (Docker Compose / multi-host Linux):** Nginx serves the static `frontend/dist` bundle at `/` and forwards `/api/*` to the Node.js backend.
- **Single-container mode (GCP Cloud Run / PaaS):** Setting `STATIC_DIR=/app/public` (configured by default in the root [`Dockerfile`](../Dockerfile)) lets Express serve the compiled SPA, immutable `/assets/*`, and SPA client-route fallback directly alongside `/api/*` on the same port.
- **Local development:** Vite's dev server proxy (`frontend/vite.config.ts`) mirrors this exact routing.

Benefits of this design:
- **Zero CORS configuration** — the browser interacts with a single origin.
- **Build once, deploy anywhere** — no API domain or environment secrets are baked into the compiled frontend bundle.
- **Simpler cookie security** — `SameSite=Lax`, `HttpOnly`, `Path=/api` session cookies work reliably without cross-site cookie flags.

---

## Database Schema

Schema migrations live in [`backend/migrations/`](../backend/migrations/) and are managed with [`node-pg-migrate`](https://salsita.github.io/node-pg-migrate/).

```mermaid
erDiagram
    users ||--o{ cats : owns
    users ||--o{ posts : authors
    users ||--o{ purrs : gives
    users ||--o{ comments : writes
    cats ||--o{ posts : features
    posts ||--o{ post_tags : tagged_with
    tags ||--o{ post_tags : applied_to
    posts ||--o{ purrs : receives
    posts ||--o{ comments : has

    users {
        bigint id PK
        text username "3-30 chars, unique CI"
        text email "unique CI"
        text password_hash "bcrypt"
        timestamptz created_at
    }

    cats {
        bigint id PK
        bigint owner_id FK
        text name
        text breed "nullable"
        text bio "nullable"
        text avatar_key "nullable, storage key"
        timestamptz created_at
        timestamptz updated_at
    }

    posts {
        bigint id PK
        bigint cat_id FK
        bigint author_id FK
        text image_key "storage key"
        integer width
        integer height
        text caption
        timestamptz created_at
    }

    tags {
        bigint id PK
        text name "unique, [a-z0-9_]{1,40}"
    }

    post_tags {
        bigint post_id PK,FK
        bigint tag_id PK,FK
    }

    purrs {
        bigint post_id PK,FK
        bigint user_id PK,FK
        timestamptz created_at
    }

    comments {
        bigint id PK
        bigint post_id FK
        bigint user_id FK
        text body
        timestamptz created_at
    }
```

### Key Database Decisions

- **Keyset pagination:** Posts and comments use monotonically increasing `bigint GENERATED ALWAYS AS IDENTITY` primary keys with composite indexes (`posts_cat_id_id_idx`, `post_tags_tag_id_post_id_idx`, `comments_post_id_id_idx`). Queries fetch `limit + 1` rows with `id < cursor` (or `id > cursor` for comments) for consistent O(log N) paging without offset drift.
- **Case-insensitive uniqueness:** `users` enforces uniqueness via expression indexes `lower(username)` and `lower(email)` while preserving the user's chosen username casing for display.
- **Keys, not URLs:** `cats.avatar_key` and `posts.image_key` store storage-relative object keys (e.g., `posts/<uuid>.webp`), never full URLs. Switching domains, CDNs, or storage backends requires zero database migrations.
- **Race-safe deletion:** Deleting a cat (`DELETE /api/cats/:id`) acquires a `SELECT ... FOR UPDATE` row lock inside a transaction before deleting child posts and collecting image keys, preventing a concurrent upload from sneaking in between key collection and deletion. Storage files are removed only after the transaction commits. Conversely, if a cat is deleted while a post image is being processed, the upload handler catches PostgreSQL foreign-key error `23503` and cleans up the orphaned file from storage.

---

## Image Processing Pipeline

All uploaded images (post photos and cat avatars) pass through [`backend/src/lib/upload.ts`](../backend/src/lib/upload.ts) and [`backend/src/lib/images.ts`](../backend/src/lib/images.ts):

1. **Multipart ingestion (`multer`):** Single-file, in-memory upload capped at `MAX_UPLOAD_MB` (default 10 MB) and pre-filtered to `image/jpeg`, `image/png`, and `image/webp`.
2. **Format inspection (`sharp`):** Actual image headers are decoded and verified against allowed formats (`jpeg`, `png`, `webp`) — MIME headers alone are never trusted.
3. **Auto-orientation & resizing:**
   - `.rotate()` normalizes EXIF orientation flags into pixel data.
   - **Post photos** use `fit: 'inside'` with `withoutEnlargement: true` capped at `IMAGE_MAX_DIMENSION` (default `1600` px).
   - **Cat avatars** use `fit: 'cover'` cropped to `400×400`.
4. **WebP re-encoding & metadata stripping:** Output is encoded as WebP (quality `82`), which strips **all EXIF (including GPS coordinates), XMP, and ICC metadata** by default.
5. **Immutable storage:** Files are stored under random UUID keys (`posts/<uuid>.webp`, `avatars/<uuid>.webp`). Because keys are never overwritten, responses are safely served with `Cache-Control: public, max-age=31536000, immutable`.

---

## Storage Abstraction

Media persistence is decoupled behind the `StorageAdapter` interface in [`backend/src/storage/types.ts`](../backend/src/storage/types.ts):

```ts
export interface StorageAdapter {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}
```

Both built-in drivers enforce the same strict storage key pattern (`^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$`) to prevent path traversal and malformed object keys.

### Built-in Local Disk Adapter (`STORAGE_DRIVER=local`)

[`LocalDiskStorage`](../backend/src/storage/local.ts) is the default for local development and single-host/VM deployments:
- Verifies resolved paths remain inside `UPLOAD_DIR`.
- Writes atomically via `<target>.tmp` followed by `fs.rename()`.
- Serves files through Express at `PUBLIC_UPLOAD_PATH` (default `/api/uploads`) with 1-year `immutable` caching.

### Built-in S3-Compatible Adapter (`STORAGE_DRIVER=s3`)

[`S3Storage`](../backend/src/storage/s3.ts) uses `@aws-sdk/client-s3` and works with **AWS S3, Cloudflare R2, Google Cloud Storage (S3 XML interoperability), MinIO, Garage, and DigitalOcean Spaces**:
- Uploads processed WebP objects with `ContentType: image/webp` and `CacheControl: public, max-age=31536000, immutable`.
- Handles `DeleteObject` idempotently (ignoring `NoSuchKey` / HTTP 404).
- Supports custom `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, optional `S3_KEY_PREFIX`, and either static keys or the default AWS credential chain.
- Automatically appends the `S3_PUBLIC_URL` origin (plus `blob:` for local upload previews) to Express's `helmet()` `Content-Security-Policy` `img-src` directive so browsers load remote media cleanly in single-container mode.

See the [Configuration Reference](configuration.md#s3-compatible-storage-variables-storage_drivers3) for all S3 variables and provider examples.

### Migrating Existing Local Uploads to S3

Because the database stores only object keys (`posts/<uuid>.webp`, `avatars/<uuid>.webp`), migrating from `local` to `s3` requires **zero database changes**:

1. Sync your existing `UPLOAD_DIR` contents into your bucket preserving the exact relative keys (under `S3_KEY_PREFIX` if configured):
   ```bash
   aws s3 sync /var/lib/mirrifeed/uploads s3://<your-bucket>/ \
     --cache-control "public, max-age=31536000, immutable"
   ```
2. Switch environment variables to `STORAGE_DRIVER=s3` with your `S3_*` settings and restart the backend.

---

## Security Architecture

| Layer | Implementation |
| --- | --- |
| **Password storage** | `bcrypt` with configurable cost (`BCRYPT_ROUNDS`, default `12`) and max input length `72` bytes. |
| **Timing-attack mitigation** | Login always runs `bcrypt.compare` against a precomputed dummy hash when a username/email is not found, keeping response times uniform. |
| **Session tokens** | HS256 JWT signed with a validated ≥ 32-char secret; delivered in `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies scoped to `/api`. |
| **HTTP headers** | `helmet()` on the backend API, `x-powered-by` disabled, plus `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy` in [`deploy/nginx/mirrifeed.conf`](../deploy/nginx/mirrifeed.conf). |
| **Input validation** | Every request body, route parameter, and query string is parsed through strict Zod schemas (`backend/src/lib/validate.ts`), and all SQL queries use parameterized placeholders (`$1`, `$2`, ...). |
| **Rate limiting** | Dual-tier `express-rate-limit` (general API + stricter auth limiter) with configurable `TRUST_PROXY` and proxy-side `X-Forwarded-For` overwriting to prevent IP spoofing. |
| **Media privacy** | Re-encoding every upload via `sharp` strips EXIF/GPS metadata and neutralizes malformed image payloads. |
| **Process isolation** | Hardened non-root Docker image (`USER node`) and locked-down systemd unit (`NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateDevices`, empty `CapabilityBoundingSet`). |
