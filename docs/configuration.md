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
| `PORT` | `integer` | `3000` | `1`–`65535` | HTTP listen port (root Cloud Run `Dockerfile` defaults to `8080` and honors Cloud Run's injected `PORT`). |
| `STATIC_DIR` | `string` | *(unset)* | Resolved to absolute path | Optional path to a compiled `frontend/dist` directory to serve the SPA directly from Express (single-container mode, e.g. Cloud Run). Leave unset when Nginx serves static files separately. |
| `TRUST_PROXY` | `string` | `loopback` | Express [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) value | Controls how `X-Forwarded-For` is interpreted for rate limiting. Accepts `true`, `false`, a hop count (e.g., `1` on Cloud Run), named ranges (`loopback`, `uniquelocal`), or specific proxy IP/CIDR (e.g., `10.0.0.10`). |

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
| `STORAGE_DRIVER` | `string` | `local` | `local`, `s3` | Active [`StorageAdapter`](architecture.md#storage-abstraction). Use `s3` for stateless/serverless deployments such as Cloud Run. |
| `UPLOAD_DIR` | `string` | `./uploads` | Resolved to absolute path | Directory where processed WebP images are stored (`STORAGE_DRIVER=local`). |
| `PUBLIC_UPLOAD_PATH` | `string` | `/api/uploads` | Trailing slashes trimmed | Public URL prefix used by `LocalDiskStorage.publicUrl()` (`STORAGE_DRIVER=local`). |
| `MAX_UPLOAD_MB` | `number` | `10` | `> 0`, `<= 100` | Maximum raw upload size per image in MiB. |
| `IMAGE_MAX_DIMENSION` | `integer` | `1600` | `256`–`8192` | Maximum width or height (px) for uploaded post images (aspect ratio preserved, never enlarged). Cat avatars are always `400×400`. |

#### S3-Compatible Storage Variables (`STORAGE_DRIVER=s3`)

| Variable | Type | Required | Constraints | Description |
| --- | --- | --- | --- | --- |
| `S3_BUCKET` | `string` | Yes | Non-empty | Target bucket name. |
| `S3_REGION` | `string` | Yes | Non-empty | Bucket region (e.g., `us-east-1` for AWS S3, `auto` for Cloudflare R2 or GCS S3-interop). |
| `S3_PUBLIC_URL` | `string` | Yes | `http://` or `https://` URL | Public base URL where browsers fetch stored objects (e.g., custom CDN domain, `https://pub-xxx.r2.dev`, or `https://storage.googleapis.com/<bucket>`). Its origin is automatically added to Express's `Content-Security-Policy` `img-src`. |
| `S3_ENDPOINT` | `string` | No | `http://` or `https://` URL | Custom S3 API endpoint for non-AWS providers. Omit for native AWS S3. |
| `S3_ACCESS_KEY_ID` | `string` | No* | Set together with `S3_SECRET_ACCESS_KEY` | Static access key (or GCS HMAC access ID). Omit both key variables to use the AWS SDK default credential chain (IAM roles / workload identity). |
| `S3_SECRET_ACCESS_KEY` | `string` | No* | Set together with `S3_ACCESS_KEY_ID` | Static secret access key (or GCS HMAC secret). |
| `S3_FORCE_PATH_STYLE` | `boolean` | No (`false`) | `true`, `false`, `1`, `0` | Use path-style URLs (`endpoint/bucket/key`) instead of virtual-hosted-style URLs. Set `true` for MinIO, Garage, or self-hosted S3 endpoints without wildcard bucket DNS. |
| `S3_KEY_PREFIX` | `string` | No | Path segments `[A-Za-z0-9_-]` | Optional key prefix (e.g., `mirrifeed`) prepended to `posts/...` and `avatars/...` when sharing a bucket. |

**Common S3 provider examples:**

| Provider | `S3_ENDPOINT` | `S3_REGION` | `S3_FORCE_PATH_STYLE` | `S3_PUBLIC_URL` |
| --- | --- | --- | --- | --- |
| **Cloudflare R2** | `https://<account-id>.r2.cloudflarestorage.com` | `auto` | `false` | `https://media.example.com` (or `https://pub-<id>.r2.dev`) |
| **Google Cloud Storage** *(HMAC)* | `https://storage.googleapis.com` | `auto` | `true` | `https://storage.googleapis.com/<bucket>` (or CDN domain) |
| **AWS S3** | *(omit)* | `us-east-1` | `false` | `https://cdn.example.com` (or `https://<bucket>.s3.us-east-1.amazonaws.com`) |
| **MinIO** | `https://s3.internal:9000` | `us-east-1` | `true` | `https://s3.example.com/<bucket>` |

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

### Local Stack ([`docker-compose.yml`](../docker-compose.yml) & [`docker-compose.s3.yml`](../docker-compose.s3.yml))

| Variable | Default | Description |
| --- | --- | --- |
| `MIRRIFEED_PORT` | `8080` | Host port mapped to the nginx frontend container. |
| `JWT_SECRET` | `local-dev-only-secret-change-me-0123456789` | Overrides the development JWT signing key. |
| `STORAGE_DRIVER` / `S3_*` | `local` | Forwarded to `backend` so you can test against an external S3 bucket; overridden automatically when using [`docker-compose.s3.yml`](../docker-compose.s3.yml). |
| `MIRRIFEED_MINIO_PORT` | `9000` | Host S3 API port for the optional MinIO container (`docker-compose.s3.yml`). |
| `MIRRIFEED_MINIO_CONSOLE_PORT` | `9001` | Host web console port for the optional MinIO container (`docker-compose.s3.yml`). |

### Production Stack ([`docker-compose.production.yml`](../docker-compose.production.yml))

Template: [`deploy/production.env.example`](../deploy/production.env.example) (copied to root `.env`).

| Variable | Default | Required | Description |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | — | **Yes** | PostgreSQL password for the `mirrifeed` role. **Must be URL-safe** (e.g., `openssl rand -hex 32`) because it is interpolated into `DATABASE_URL`. |
| `JWT_SECRET` | — | **Yes** | Separate random secret (`openssl rand -hex 32`, ≥ 32 chars). |
| `MIRRIFEED_BIND_ADDRESS` | `127.0.0.1` | No | Host interface for the frontend container port. Keep on loopback or a firewalled private IP behind your HTTPS proxy. |
| `MIRRIFEED_PORT` | `8080` | No | Host port mapped to container port `80`. |

All optional backend tuning and S3 storage variables (`DATABASE_POOL_MAX`, `JWT_EXPIRES_IN_DAYS`, `STORAGE_DRIVER`, `S3_*`, `MAX_UPLOAD_MB`, `IMAGE_MAX_DIMENSION`, `BCRYPT_ROUNDS`, `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_15_MIN`) are also forwarded from `.env`.

---

## Upload Size Alignment

Because multipart form payloads add small framing overhead around the raw image file, keep reverse proxy body limits **slightly larger** than `MAX_UPLOAD_MB`:

| Layer | Location | Default | Recommendation |
| --- | --- | --- | --- |
| Backend API | `MAX_UPLOAD_MB` | `10` MiB | Desired max image size |
| Container Nginx | [`frontend/docker/nginx.conf`](../frontend/docker/nginx.conf) | `12m` | `MAX_UPLOAD_MB + 2` MiB (if increasing `MAX_UPLOAD_MB` above `10`, update this file too) |
| Host Reverse Proxy | [`deploy/nginx/mirrifeed.conf`](../deploy/nginx/mirrifeed.conf) | `12m` | `>=` Container Nginx limit |
| GCP Cloud Run | Google Front End (HTTP/1.1) | `32 MiB` | Fixed platform limit; works out of the box with `MAX_UPLOAD_MB <= 10` |
