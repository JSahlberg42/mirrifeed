# mirriFeed 🐾

Awesome cat images sharing platform, MEOW! mirriFeed is a small Instagram-style app for cat
photos: cat profiles, photo posts with `#tags`, a chronological feed, "Purrs" and comments.

- **`frontend/`** – React + TypeScript + Vite SPA, mobile-first, compiled to static files.
- **`backend/`** – Node.js + TypeScript REST API (Express 5), PostgreSQL, JWT auth, `sharp` image pipeline.
- **`deploy/`** – Nginx site, systemd unit and PostgreSQL bootstrap script.

```
            HTTPS                              private network
 browser ─────────► proxy host (nginx) ──/api/*──► app host (node, systemd) ──► PostgreSQL
                    serves frontend/dist            UPLOAD_DIR on local disk      (external)
```

The SPA only ever calls relative `/api/...` URLs, so the browser sees a single origin: no API
domain is baked into the build and no CORS configuration is needed.

## Features

- Register / log in with username or email + password (`bcrypt`), JWT in an HTTP-only cookie
  (a `Bearer` token in the `Authorization` header is accepted too).
- Multiple cat profiles per user (name, breed, bio, avatar).
- Photo upload (JPEG, PNG, WebP) to a cat with caption and tags (`#loaf #blep`, also parsed from
  the caption). Images are auto-rotated, resized, re-encoded to WebP and stripped of EXIF/GPS metadata.
- Chronological feed with cursor pagination, tag filter pages, per-cat galleries.
- Purr toggle with live counts; comments (create, list, delete your own).

## Repository layout

```
backend/
  migrations/        SQL migrations (node-pg-migrate)
  src/config.ts      all environment variables, validated at startup
  src/storage/       StorageAdapter interface + local disk implementation
  src/lib/           image processing, uploads, tags, pagination, errors
  src/routes/        auth, cats, posts (feed, purrs, comments), comments, tags
  test/              vitest unit + API integration tests
  .env.example       backend configuration template
frontend/
  src/api.ts         typed client for the relative /api endpoints
  src/pages/, src/components/
  .env.example       dev-only settings (API proxy target)
docker-compose.yml   full local stack (db, migrations, API, nginx + SPA)
docker-compose.production.yml   production stack (HTTPS proxy required)
backend/Dockerfile, frontend/Dockerfile (+ frontend/docker/nginx.conf)
deploy/
  nginx/mirrifeed.conf               proxy host site (static SPA + /api proxy + TLS)
  systemd/mirrifeed-backend.service  app host service unit
  postgres/init.sql                  role + database bootstrap
```

## Quick start: full stack with Docker Compose

To try the whole stack on one machine (Docker Engine with Compose v2):

```bash
docker compose up --build        # open http://localhost:8080
docker compose logs -f backend   # API logs
docker compose down              # stop; add -v to also delete the database and uploads
```

[`docker-compose.yml`](docker-compose.yml) mirrors the production layout:

| Service | Image | Role |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | PostgreSQL, data in the `pgdata` volume |
| `migrate` | `backend/Dockerfile` | runs `npm run migrate:up` once, then exits |
| `backend` | `backend/Dockerfile` | API on port 3000 (internal only), images in the `uploads` volume |
| `frontend` | `frontend/Dockerfile` | nginx serving the built SPA and proxying `/api/` to `backend` ([config](frontend/docker/nginx.conf)) |

Set `MIRRIFEED_PORT` to use a different host port, and `JWT_SECRET` to override the development
secret. The credentials in the file are local-testing defaults; the auth cookie is not `Secure`
because the stack runs over plain HTTP. For a database shell: `docker compose exec db psql -U mirrifeed`.

## Production deployment with Docker Compose

This single-host setup requires Docker Engine with Compose v2 and an HTTPS reverse proxy on the
host. The Compose frontend listens on loopback by default; only the proxy should be able to reach
it. The database and API have no published ports.

```bash
umask 077
cp deploy/production.env.example .env
# Edit .env: set POSTGRES_PASSWORD and JWT_SECRET to separate values from
# `openssl rand -hex 32`. POSTGRES_PASSWORD must be URL-safe hex.
docker compose -f docker-compose.production.yml up -d --build
docker compose -f docker-compose.production.yml logs -f
```

Configure the HTTPS proxy to forward **all** paths to `http://127.0.0.1:8080` (or the address and
port in `.env`), preserving the `Host` header. Terminate TLS at the proxy and permit request bodies
of at least 12 MiB. The container nginx has a 12 MiB body limit, so `MAX_UPLOAD_MB` must not exceed
10 without also changing that limit. Secure cookies require clients to use HTTPS.

The container nginx overwrites forwarded client addresses with the proxy's address. Consequently,
the backend's IP rate limits apply to all users collectively behind that proxy; enforce per-client
limits at the HTTPS proxy as well. If the proxy is on another host, bind to a private interface and
firewall the port so only that proxy can reach it. Never expose the plain HTTP port publicly.

The `migrate` service applies migrations before the API starts. For upgrades, update the checkout
and run the same `up -d --build` command. The `pgdata` and `uploads` named volumes persist across
restarts and are separate from the local Compose stack; back up both together.
`docker compose -f docker-compose.production.yml down` stops the stack without deleting them;
adding `-v` deletes both. PostgreSQL initializes its password only
when the data volume is first created: changing `.env` later does not change the database password;
rotate it in PostgreSQL as well. Keep `.env` private and back it up securely.

## Local development

Requirements: Node.js 22 LTS (or newer) and PostgreSQL 14+.

```bash
# 1. Database
sudo -u postgres psql -c "CREATE ROLE mirri LOGIN PASSWORD 'mirri' CREATEDB;"
sudo -u postgres createdb -O mirri mirrifeed

# 2. Backend (http://127.0.0.1:3000)
cd backend
npm install
cp .env.example .env
#   edit .env: NODE_ENV=development, HOST=127.0.0.1, COOKIE_SECURE=false, TRUST_PROXY=loopback,
#   UPLOAD_DIR=./uploads, DATABASE_URL=postgres://mirri:mirri@localhost:5432/mirrifeed,
#   JWT_SECRET=<any 32+ char string>
npm run migrate:up
npm run dev

# 3. Frontend (http://localhost:5173, proxies /api to the backend)
cd ../frontend
npm install
npm run dev
```

### Checks

```bash
cd backend
npm run typecheck && npm run build
# Integration tests need an empty, disposable database (tables are truncated):
createdb -O mirri mirrifeed_test
TEST_DATABASE_URL=postgres://mirri:mirri@localhost:5432/mirrifeed_test npm test

cd ../frontend
npm run lint && npm run build
```

Without `TEST_DATABASE_URL` only the unit tests run; the API tests are skipped.

### Migrations

```bash
npm run migrate:up                 # apply all pending migrations
npm run migrate:down               # roll back the last migration
npm run migrate:create -- add-x    # new SQL file in backend/migrations
```

They read `DATABASE_URL` from the environment (or `backend/.env`).

## Configuration (backend)

All settings are environment variables; see [`backend/.env.example`](backend/.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` turns on `Secure` cookies by default |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | listen address |
| `DATABASE_URL` | – (required) | PostgreSQL URL; SSL via `?sslmode=require` or `sslmode=verify-full&sslrootcert=/path/ca.pem` |
| `DATABASE_POOL_MAX` | `10` | connection pool size |
| `JWT_SECRET` | – (required, ≥ 32 chars) | token signing key (`openssl rand -base64 48`) |
| `JWT_EXPIRES_IN_DAYS` | `7` | session lifetime |
| `COOKIE_SECURE` | `true` in production | `Secure` flag on the auth cookie |
| `TRUST_PROXY` | `loopback` | Express `trust proxy`: proxy host IP/CIDR, hop count, `true`/`false` |
| `STORAGE_DRIVER` | `local` | storage adapter |
| `UPLOAD_DIR` | `./uploads` | where images are written (local driver) |
| `PUBLIC_UPLOAD_PATH` | `/api/uploads` | URL prefix for stored images |
| `MAX_UPLOAD_MB` | `10` | max upload size; keep nginx `client_max_body_size` slightly larger |
| `IMAGE_MAX_DIMENSION` | `1600` | longest edge of stored post images |
| `BCRYPT_ROUNDS` | `12` | password hashing cost |
| `RATE_LIMIT_PER_MINUTE` | `300` | general API rate limit per IP |
| `AUTH_RATE_LIMIT_PER_15_MIN` | `30` | login/register attempts per IP |

The frontend has no runtime configuration; `VITE_DEV_API_TARGET` only affects `npm run dev`.

## API overview

All routes are under `/api`. Ids are strings. Write routes need authentication.

| Method & path | Description |
| --- | --- |
| `POST /auth/register` `{username, email, password}` | create account, sets cookie, returns `{user, token}` |
| `POST /auth/login` `{login, password}` | `login` = username or email |
| `POST /auth/logout`, `GET /auth/me` | end session / current user |
| `GET /cats?mine=true` or `?owner=<username>` | list cat profiles |
| `POST /cats` (multipart: `name`, `breed`, `bio`, `avatar`) | create cat |
| `GET /cats/:id`, `PATCH /cats/:id`, `DELETE /cats/:id` | view / edit (owner, `removeAvatar=true` clears the avatar) / delete |
| `GET /cats/:id/posts?cursor=&limit=` | cat gallery |
| `GET /posts?cursor=&limit=&tag=` | feed, newest first; response `{items, nextCursor}` |
| `POST /posts` (multipart: `image`, `catId`, `caption`, `tags`) | upload a photo |
| `GET /posts/:id`, `DELETE /posts/:id` | view / delete own post |
| `POST /posts/:id/purr` | toggle purr → `{purred, purrCount}` |
| `GET /posts/:id/comments`, `POST /posts/:id/comments` `{body}` | list / add comments |
| `DELETE /comments/:id` | delete own comment |
| `GET /tags` | popular tags |
| `GET /health` | liveness probe |
| `GET /uploads/...` | stored images (local storage driver) |

## Production deployment (Linux)

The example uses three machines on a private network – adjust addresses to your setup:

| Host | Example address | Runs |
| --- | --- | --- |
| proxy host | public IP, private `10.0.0.10` | nginx + static frontend |
| app host | `10.0.0.20` | Node.js API on port 3000 (systemd) |
| database | `db.internal` | PostgreSQL (managed or self-hosted) |

### 1. PostgreSQL

On any machine with `psql` and admin access to the database server:

```bash
psql "host=db.internal user=postgres dbname=postgres sslmode=require" \
     -v app_password="'a-strong-password'" -f deploy/postgres/init.sql
```

This creates the `mirrifeed` role and database (on managed services, create them through the
provider's console instead). Allow connections from the app host only (`pg_hba.conf` /
provider firewall) and enable SSL. The schema is created in step 2 by the migrations.

### 2. App host (backend)

```bash
# Node.js 22 LTS from your distribution or NodeSource, plus build tools for native modules
sudo apt-get install -y nodejs build-essential
sudo useradd --system --home /opt/mirrifeed --shell /usr/sbin/nologin mirrifeed

# Code (git clone, or rsync a release) and build
sudo mkdir -p /opt/mirrifeed && sudo chown "$USER" /opt/mirrifeed
git clone https://github.com/JSahlberg42/mirrifeed.git /opt/mirrifeed
cd /opt/mirrifeed/backend
npm ci
npm run build
npm prune --omit=dev

# Configuration (readable by root and the service only)
sudo mkdir -p /etc/mirrifeed
sudo install -m 640 -o root -g mirrifeed .env.example /etc/mirrifeed/backend.env
sudoedit /etc/mirrifeed/backend.env
#   DATABASE_URL=postgres://mirrifeed:PASSWORD@db.internal:5432/mirrifeed?sslmode=require
#   JWT_SECRET=$(openssl rand -base64 48)
#   HOST=10.0.0.20  TRUST_PROXY=10.0.0.10  UPLOAD_DIR=/var/lib/mirrifeed/uploads

# Database schema (repeat after every upgrade). node-pg-migrate is a runtime dependency.
sudo bash -c 'set -a; . /etc/mirrifeed/backend.env; set +a; npm run migrate:up'

# Service (systemd creates /var/lib/mirrifeed via StateDirectory=)
sudo cp ../deploy/systemd/mirrifeed-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mirrifeed-backend
curl http://10.0.0.20:3000/api/health      # {"status":"ok"}
journalctl -u mirrifeed-backend -f
```

Only the proxy host should reach port 3000, e.g. with ufw:

```bash
sudo ufw allow from 10.0.0.10 to any port 3000 proto tcp
```

**Containers:** the API is a plain `node dist/server.js` process configured only through
environment variables, so it can also run from the image built by
[`backend/Dockerfile`](backend/Dockerfile) (mount a volume at `UPLOAD_DIR`, run
`npm run migrate:up` in the same image before starting).

### 3. Proxy host (frontend + nginx)

Build the SPA (on the proxy host or in CI – the output is plain static files):

```bash
cd frontend
npm ci
npm run build
sudo mkdir -p /var/www/mirrifeed
sudo rsync -a --delete dist/ /var/www/mirrifeed/
```

Install nginx and the site config:

```bash
sudo apt-get install -y nginx certbot
sudo cp deploy/nginx/mirrifeed.conf /etc/nginx/sites-available/mirrifeed.conf
sudoedit /etc/nginx/sites-available/mirrifeed.conf   # server_name, upstream app host address
sudo ln -s /etc/nginx/sites-available/mirrifeed.conf /etc/nginx/sites-enabled/
```

Get a TLS certificate (the config expects Let's Encrypt paths). For the first run, comment out
the `listen 443` server block, reload nginx, then:

```bash
sudo mkdir -p /var/www/letsencrypt
sudo certbot certonly --webroot -w /var/www/letsencrypt -d cats.example.com
# re-enable the 443 block
sudo nginx -t && sudo systemctl reload nginx
```

nginx serves `/` from `/var/www/mirrifeed` (unknown paths fall back to `index.html` for client
routing), caches hashed `/assets/` forever and proxies `/api/` – including `/api/uploads/` – to
the app host. It overwrites `X-Forwarded-For`, and the backend trusts it only from `TRUST_PROXY`,
so rate limiting sees real client IPs.

Using **Traefik** or another proxy instead works the same way: route `PathPrefix(/api)` to
`http://10.0.0.20:3000`, everything else to a static file server for `frontend/dist` with an
`index.html` fallback, and allow request bodies of at least `MAX_UPLOAD_MB`.

### Upgrades

```bash
# app host
cd /opt/mirrifeed && git pull
cd backend && npm ci && npm run build && npm prune --omit=dev
sudo bash -c 'set -a; . /etc/mirrifeed/backend.env; set +a; npm run migrate:up'
sudo systemctl restart mirrifeed-backend
# proxy host
cd frontend && npm ci && npm run build && sudo rsync -a --delete dist/ /var/www/mirrifeed/
```

### Backups

Back up both the database (`pg_dump -Fc`) and `UPLOAD_DIR` (`/var/lib/mirrifeed/uploads`) – posts
reference image files by key.

## Image storage and S3-compatible backends

Uploads go through the `StorageAdapter` interface in
[`backend/src/storage/types.ts`](backend/src/storage/types.ts):

```ts
interface StorageAdapter {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}
```

The database stores only object keys (`posts/<uuid>.webp`), never URLs, so the storage backend can
change without migrating rows. To use S3, MinIO, Garage, R2 etc.:

1. Implement `S3Storage` with `@aws-sdk/client-s3` (`PutObject`/`DeleteObject`, custom `endpoint`
   and `forcePathStyle` for non-AWS providers). `publicUrl` returns a bucket/CDN URL.
2. Add `s3` to `STORAGE_DRIVER` and its settings (bucket, region, endpoint, keys, public base URL)
   in `src/config.ts`, and a `case 's3'` in `createStorage` (`src/storage/index.ts`).
3. Copy existing files from `UPLOAD_DIR` into the bucket with the same keys.

## License

GNU General Public License v3.0 – see [LICENSE](LICENSE).
