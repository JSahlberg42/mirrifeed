# Configuration Reference

mirriFeed follows twelve-factor configuration: the backend is configured entirely via environment variables validated at startup by Zod ([`backend/src/config.ts`](../backend/src/config.ts)). Invalid or missing required variables fail fast before the HTTP server binds.

---

## Backend Environment Variables

Template: [`backend/.env.example`](../backend/.env.example)

### Server & Network

| Variable | Type | Default | Constraints | Description |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | `string` | `development` | `development`, `production`, `test` | Runtime mode. Setting `production` enables `Secure` cookies by default. |
| `HOST` | `string` | `127.0.0.1` | — | Network interface to bind. Use `0.0.0.0` in containers or a private IP on dedicated app hosts. |
| `PORT` | `integer` | `3000` | `1`–`65535` | HTTP listen port. |
| `TRUST_PROXY` | `string` | `loopback` | Express [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) value | Controls how `X-Forwarded-For` is interpreted for rate limiting. Accepts `true`, `false`, a hop count (e.g., `1`), named ranges (`loopback`, `uniquelocal`), or specific proxy IP/CIDR (e.g., `10.0.0.10`). |

### Database

| Variable | Type | Default | Constraints | Description |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | `string` | *(required)* | Non-empty PostgreSQL URI | Connection string, e.g. `postgres://mirrifeed:pass@db.internal:5432/mirrifeed?sslmode=require`. SSL is configured via URI query params (`?sslmode=require` or `?sslmode=verify-full&sslrootcert=/path/to/ca.pem`). |
| `DATABASE_POOL_MAX` | `integer` | `10` | `>= 1` | Maximum concurrent connections in the `pg` pool. |

### Authentication & Sessions

| Variable | Type | Default | Constraints | Description |
| --- | --- | --- | --- | --- |
| `JWT_SECRET` | `string` | *(required)* | Min `32` characters | HS256 JWT signing key. Generate with `openssl rand -base64 48` or `openssl rand -hex 32`. |
| `JWT_EXPIRES_IN_DAYS` | `integer` | `7` | `>= 1` | Session JWT and cookie lifetime in days. |
| `COOKIE_SECURE` | `boolean` | `true` in `production`, `false` otherwise | `true`, `false`, `1`, `0` | Sets the `Secure` attribute on the `mirri_token` cookie. Always keep `true` behind HTTPS; set `false` only for plain-HTTP local testing. |
| `BCRYPT_ROUNDS` | `integer` | `12` | `4`–`15` | `bcrypt` cost factor for password hashing. Higher values slow down brute-force attacks at the cost of CPU time per login/registration. |

### Media & Storage

| Variable | Type | Default | Constraints | Description |
| --- | --- | --- | --- | --- |
| `STORAGE_DRIVER` | `string` | `local` | `local` | Active [`StorageAdapter`](architecture.md#storage-abstraction--s3-compatible-backends). |
| `UPLOAD_DIR` | `string` | `./uploads` | Resolved to absolute path | Directory where processed WebP images are stored (`STORAGE_DRIVER=local`). |
| `PUBLIC_UPLOAD_PATH` | `string` | `/api/uploads` | Trailing slashes trimmed | Public URL prefix used by `LocalDiskStorage.publicUrl()`. |
| `MAX_UPLOAD_MB` | `number` | `10` | `> 0`, `<= 100` | Maximum raw upload size per image in MiB. |
| `IMAGE_MAX_DIMENSION` | `integer` | `1600` | `256`–`8192` | Maximum width or height (px) for uploaded post images (aspect ratio preserved, never enlarged). Cat avatars are always `400×400`. |

### Rate Limiting

| Variable | Type | Default | Constraints | Description |
| --- | --- | --- | --- | --- |
| `RATE_LIMIT_PER_MINUTE` | `integer` | `300` | `>= 1` | General API requests per client IP per 1-minute window. |
| `AUTH_RATE_LIMIT_PER_15_MIN` | `integer` | `30` | `>= 1` | Login/registration attempts per client IP per 15-minute window. |

---

## Frontend Environment Variables

Template: [`frontend/.env.example`](../frontend/.env.example)

The compiled frontend has **no runtime environment variables** — it calls relative `/api/...` paths on the current origin.

| Variable | Default | Scope | Description |
| --- | --- | --- | --- |
| `VITE_DEV_API_TARGET` | `http://127.0.0.1:3000` | Dev server only (`npm run dev`) | Upstream backend URL for Vite's `/api` proxy. |

---

## Docker Compose Variables

### Local Stack ([`docker-compose.yml`](../docker-compose.yml))

| Variable | Default | Description |
| --- | --- | --- |
| `MIRRIFEED_PORT` | `8080` | Host port mapped to the nginx frontend container. |
| `JWT_SECRET` | `local-dev-only-secret-change-me-0123456789` | Overrides the development JWT signing key. |

### Production Stack ([`docker-compose.production.yml`](../docker-compose.production.yml))

Template: [`deploy/production.env.example`](../deploy/production.env.example) (copied to root `.env`).

| Variable | Default | Required | Description |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | — | **Yes** | PostgreSQL password for the `mirrifeed` role. **Must be URL-safe** (e.g., `openssl rand -hex 32`) because it is interpolated into `DATABASE_URL`. |
| `JWT_SECRET` | — | **Yes** | Separate random secret (`openssl rand -hex 32`, ≥ 32 chars). |
| `MIRRIFEED_BIND_ADDRESS` | `127.0.0.1` | No | Host interface for the frontend container port. Keep on loopback or a firewalled private IP behind your HTTPS proxy. |
| `MIRRIFEED_PORT` | `8080` | No | Host port mapped to container port `80`. |

All optional backend tuning variables (`DATABASE_POOL_MAX`, `JWT_EXPIRES_IN_DAYS`, `MAX_UPLOAD_MB`, `IMAGE_MAX_DIMENSION`, `BCRYPT_ROUNDS`, `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_15_MIN`) are also forwarded from `.env`.

---

## Upload Size Alignment

Because multipart form payloads add small framing overhead around the raw image file, keep reverse proxy body limits **slightly larger** than `MAX_UPLOAD_MB`:

| Layer | Location | Default | Recommendation |
| --- | --- | --- | --- |
| Backend API | `MAX_UPLOAD_MB` | `10` MiB | Desired max image size |
| Container Nginx | [`frontend/docker/nginx.conf`](../frontend/docker/nginx.conf) | `12m` | `MAX_UPLOAD_MB + 2` MiB (if increasing `MAX_UPLOAD_MB` above `10`, update this file too) |
| Host Reverse Proxy | [`deploy/nginx/mirrifeed.conf`](../deploy/nginx/mirrifeed.conf) | `12m` | `>=` Container Nginx limit |
