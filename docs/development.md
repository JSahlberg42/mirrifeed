# Local Development & Testing Guide

This guide covers running mirriFeed locally, executing the unit and integration test suites, managing database migrations, and navigating the codebase.

---

## Prerequisites

- **Docker Engine with Compose v2** — for the one-command local stack, **or**
- **Node.js 22 LTS** (or newer; minimum engine `>= 20`) and **PostgreSQL 14+** — for native hot-reload development.

---

## Option 1: Full Stack with Docker Compose

Ideal for trying the app locally or testing the exact production proxy topology:

```bash
docker compose up --build        # open http://localhost:8080
docker compose logs -f backend   # follow backend API logs
docker compose exec db psql -U mirrifeed   # open a PostgreSQL shell
docker compose down              # stop containers (keeps pgdata & uploads volumes)
docker compose down -v           # stop containers and wipe database + uploads
```

[`docker-compose.yml`](../docker-compose.yml) runs four services:

| Service | Image / Build | Role |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | PostgreSQL persisted in the `pgdata` volume |
| `migrate` | `backend/Dockerfile` | Runs `npm run migrate:up` once and exits |
| `backend` | `backend/Dockerfile` | Express API on internal port `3000`, images in `uploads` volume |
| `frontend` | `frontend/Dockerfile` | Nginx serving the compiled SPA and proxying `/api/` to `backend` |

Set `MIRRIFEED_PORT=9090` to bind a different host port, or `JWT_SECRET=...` to override the local default secret.

### Testing S3 storage locally with Docker Compose (MinIO)

To test `STORAGE_DRIVER=s3` completely offline, layer [`docker-compose.s3.yml`](../docker-compose.s3.yml) on top of the base stack:

```bash
docker compose -f docker-compose.yml -f docker-compose.s3.yml up --build
```

This adds a local **MinIO** container (`http://localhost:9000` API, `http://localhost:9001` web console with `minioadmin` / `minioadmin`), automatically creates a public `mirrifeed` bucket via `minio-init`, and points the `backend` container at MinIO (`S3_ENDPOINT=http://minio:9000`, `S3_PUBLIC_URL=http://localhost:9000/mirrifeed`).

To tear down and wipe the MinIO bucket volume as well:

```bash
docker compose -f docker-compose.yml -f docker-compose.s3.yml down -v
```

Alternatively, `docker-compose.yml` forwards `STORAGE_DRIVER` and all `S3_*` environment variables, so you can also point the local stack at an external S3/R2/GCS test bucket without running MinIO.

---

## Option 2: Native Hot-Reload Development

### 1. Create a local PostgreSQL database

```bash
sudo -u postgres psql -c "CREATE ROLE mirri LOGIN PASSWORD 'mirri' CREATEDB;"
sudo -u postgres createdb -O mirri mirrifeed
```

### 2. Start the backend (`http://127.0.0.1:3000`)

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` for local development:

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
DATABASE_URL=postgres://mirri:mirri@localhost:5432/mirrifeed
JWT_SECRET=local-development-secret-at-least-32-chars
COOKIE_SECURE=false
TRUST_PROXY=loopback
UPLOAD_DIR=./uploads
```

Run migrations and start the watch server (`tsx watch`):

```bash
npm run migrate:up
npm run dev
```

### 3. Start the frontend (`http://localhost:5173`)

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Vite serves the React app at `http://localhost:5173` and automatically proxies `/api/*` requests to `http://127.0.0.1:3000` (override via `VITE_DEV_API_TARGET` in `frontend/.env`).

---

## Running Checks & Tests

### Backend

```bash
cd backend
npm run typecheck    # TypeScript check across src/ and test/
npm run build        # Compile TypeScript to dist/
npm test             # Run Vitest unit tests (test/lib.test.ts)
```

To also run the **PostgreSQL API integration tests** (`backend/test/api.test.ts`), point `TEST_DATABASE_URL` at an empty, disposable database (tables are truncated between test cases):

```bash
createdb -O mirri mirrifeed_test
TEST_DATABASE_URL=postgres://mirri:mirri@localhost:5432/mirrifeed_test npm test
```

> [!NOTE]
> When `TEST_DATABASE_URL` is unset, `api.test.ts` is automatically skipped and only unit tests run.

### Frontend

```bash
cd frontend
npm run typecheck    # TypeScript project build check (tsc -b)
npm run lint         # oxlint static analysis
npm run build        # Typecheck + production Vite bundle in dist/
npm run preview      # Preview the built production bundle locally
```

---

## Database Migrations

Migrations are plain SQL files in [`backend/migrations/`](../backend/migrations/) managed by `node-pg-migrate`. All commands read `DATABASE_URL` from the environment or `backend/.env`:

```bash
cd backend
npm run migrate:up                   # Apply all pending migrations
npm run migrate:down                 # Roll back the most recent migration
npm run migrate:create -- add-index  # Scaffold a new SQL migration file
```

Each SQL migration file uses `-- Up Migration` and `-- Down Migration` markers so rollbacks remain clean and reversible.

---

## Codebase Map

### Backend (`backend/`)

```text
backend/
├── migrations/          SQL schema migrations (node-pg-migrate)
├── src/
│   ├── app.ts           Express app wiring, Helmet, rate limiting, error handler
│   ├── auth.ts          JWT signing/verification, cookie & Bearer middleware
│   ├── config.ts        Zod-validated environment configuration
│   ├── context.ts       AppContext dependency container (config, db, storage)
│   ├── db.ts            PostgreSQL pool and withTransaction helper
│   ├── server.ts        HTTP server entrypoint and graceful SIGTERM/SIGINT shutdown
│   ├── lib/
│   │   ├── errors.ts    HttpError class and HTTP status helpers
│   │   ├── images.ts    sharp validation, auto-rotate, resize, WebP & EXIF stripping
│   │   ├── pagination.ts Keyset cursor pagination schema and helper
│   │   ├── tags.ts      Tag normalization and #hashtag extraction
│   │   ├── upload.ts    multer single-image memory upload middleware
│   │   └── validate.ts  Zod request parsing and numeric ID param schema
│   ├── routes/
│   │   ├── auth.ts      /api/auth/* (register, login, logout, me)
│   │   ├── cats.ts      /api/cats/* (CRUD, avatars, per-cat galleries)
│   │   ├── comments.ts  /api/comments/* (delete comment)
│   │   ├── posts.ts     /api/posts/* (feed, upload, purrs, comments)
│   │   ├── tags.ts      /api/tags (popular tags)
│   │   ├── queries.ts   Shared SQL queries (CAT_SELECT, findPosts)
│   │   └── serializers.ts DB row → camelCase JSON serializers
│   └── storage/
│       ├── types.ts     StorageAdapter interface & storage key validation
│       ├── local.ts     LocalDiskStorage (atomic writes + traversal checks)
│       ├── s3.ts        S3Storage (AWS S3, Cloudflare R2, GCS S3-interop, MinIO)
│       └── index.ts     Storage factory
└── test/
    ├── lib.test.ts      Unit tests (tags, pagination, config, sharp, local/S3 storage, SPA/CSP)
    └── api.test.ts      End-to-end Supertest + PostgreSQL API integration tests
```

### Frontend (`frontend/`)

```text
frontend/
├── docker/nginx.conf    Container Nginx config (SPA fallback + /api proxy)
├── public/favicon.svg   App icon
└── src/
    ├── App.tsx          React Router route definitions
    ├── api.ts           Typed fetch client for relative /api/* endpoints
    ├── auth.tsx         React auth context & session bootstrap
    ├── time.ts          Relative timestamp formatting
    ├── index.css        Mobile-first stylesheet
    ├── components/      Reusable UI (Layout, PostCard, PostList, PurrButton, CatForm, Avatar, Caption, RequireAuth)
    └── pages/           Route pages (FeedPage, PostPage, CatPage, MyCatsPage, NewPostPage, LoginPage, RegisterPage, NotFoundPage)
```

### SPA Routes

| Path | Auth | Description |
| --- | --- | --- |
| `/` | Public | Global chronological cat photo feed + popular tag chips |
| `/tags/:tag` | Public | Tag-filtered feed |
| `/posts/:id` | Public | Single post view with comments and Purr toggle |
| `/cats/:id` | Public | Cat profile details and photo gallery (with owner edit/delete controls) |
| `/login` | Public | Log in with username or email |
| `/register` | Public | Create a new account |
| `/cats` | Required | Manage your cat profiles and add new cats |
| `/new` | Required | Upload a new cat photo post |
