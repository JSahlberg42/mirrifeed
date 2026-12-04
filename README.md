<div align="center">

<img src="frontend/public/favicon.svg" alt="mirriFeed logo" width="84" height="84" />

# mirriFeed

**A self-hostable, privacy-conscious photo sharing platform built exclusively for cats.** 🐾

[![CI](https://github.com/JSahlberg42/mirrifeed/actions/workflows/ci.yml/badge.svg)](https://github.com/JSahlberg42/mirrifeed/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)

[Features](#features) · [Quick Start](#quick-start) · [Documentation](#documentation) · [Architecture](#architecture) · [Deployment](#production-deployment) · [Contributing](CONTRIBUTING.md)

</div>

---

**mirriFeed** is a lightweight, Instagram-style web application for sharing cat photos — complete with multiple cat profiles per account, `#tag` discovery, a reverse-chronological feed, **"Purr"** reactions, and comments.

Built with a **same-origin architecture** (zero CORS configuration, no API domain baked into the frontend bundle) and a **privacy-first image pipeline** (every upload is auto-oriented, resized, re-encoded to WebP, and stripped of all EXIF/GPS metadata).

## Features

- **Cat Profiles** — Create and manage multiple cat profiles per user with name, breed, bio, square `400×400` avatar, and dedicated per-cat photo galleries.
- **Privacy-First Image Pipeline** — Validates JPEG, PNG, and WebP headers via `sharp`, auto-orients, resizes, re-encodes to WebP, and strips all EXIF/GPS/XMP metadata before storing under immutable UUID keys.
- **Chronological Feed & Tags** — Keyset-paginated feed with automatic `#hashtag` extraction from captions, tag normalization, popular tag chips, and tag-filtered views.
- **Purrs & Comments** — One-tap Purr reaction toggle with live counts, plus chronological comments (create, paginate, delete your own).
- **Hardened Authentication** — Username or email login with `bcrypt` hashing, constant-time dummy-hash checks against user enumeration, HS256 JWTs in `HttpOnly` / `SameSite=Lax` cookies (plus `Authorization: Bearer` support for API clients), Helmet headers, and dual-tier rate limiting.
- **Pluggable Media Storage** — Built-in support for both **local disk** (`STORAGE_DRIVER=local`, atomic writes + path-traversal protection) and **S3-compatible object storage** (`STORAGE_DRIVER=s3` — AWS S3, Cloudflare R2, Google Cloud Storage S3-interop, and MinIO).
- **Deploy Anywhere** — Ships with a single-container **GCP Cloud Run** image (`Dockerfile`), single-host **Docker Compose** stacks (local & production), and **multi-host Linux** templates (Nginx, hardened systemd unit, PostgreSQL init script).

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, TypeScript, React Router 7, Vite 8, `oxlint` |
| **Backend** | Node.js 22 LTS, Express 5, TypeScript, Zod 4, `sharp`, `multer`, `bcrypt`, `helmet` |
| **Database** | PostgreSQL 14+ (`pg` connection pool, SQL migrations via `node-pg-migrate`) |
| **Testing** | Vitest 5, Supertest (unit + real PostgreSQL API integration tests) |
| **Operations** | Docker Compose v2, Nginx, systemd hardening |

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>(React SPA)"]
    Proxy["Reverse Proxy<br/>(Nginx / Caddy / Traefik)"]
    API["Node.js API<br/>(Express 5 + sharp)"]
    DB[("PostgreSQL")]
    Storage[("Uploads<br/>(Disk / S3)")]

    Browser -- "HTTPS (same origin)" --> Proxy
    Proxy -- "Static SPA (/)" --> Proxy
    Proxy -- "/api/*" --> API
    API -- "SQL" --> DB
    API -- "StorageAdapter" --> Storage
```

The frontend calls only relative `/api/...` paths. In production, the reverse proxy serves `frontend/dist` and forwards `/api/*` to the backend; in development, Vite's dev server mirrors the exact same routing.

## Quick Start

### Try the full stack with Docker Compose

Requires Docker Engine with Compose v2:

```bash
git clone https://github.com/JSahlberg42/mirrifeed.git
cd mirrifeed
docker compose up --build
```

Open **[http://localhost:8080](http://localhost:8080)** in your browser.

```bash
docker compose logs -f backend            # follow API logs
docker compose exec db psql -U mirrifeed  # PostgreSQL shell
docker compose down                       # stop (preserves database & uploads)
docker compose down -v                    # stop and wipe database + uploads

# Or test S3 storage locally with bundled MinIO (console at http://localhost:9001):
docker compose -f docker-compose.yml -f docker-compose.s3.yml up --build
```

> [!NOTE]
> [`docker-compose.yml`](docker-compose.yml) uses plain HTTP (`COOKIE_SECURE=false`) and default development credentials. For production, use [`docker-compose.production.yml`](docker-compose.production.yml) as described in the [Production Deployment Guide](docs/deployment.md).

### Local development (hot reload)

Requires **Node.js 22 LTS** and **PostgreSQL 14+**:

```bash
# 1. Create a local database
sudo -u postgres psql -c "CREATE ROLE mirri LOGIN PASSWORD 'mirri' CREATEDB;"
sudo -u postgres createdb -O mirri mirrifeed

# 2. Configure & start the backend (http://127.0.0.1:3000)
cd backend
npm install
cp .env.example .env   # set NODE_ENV=development, COOKIE_SECURE=false, DATABASE_URL, JWT_SECRET
npm run migrate:up
npm run dev

# 3. Start the frontend (http://localhost:5173, proxies /api to backend)
cd ../frontend
npm install
npm run dev
```

See the **[Local Development & Testing Guide](docs/development.md)** for full instructions on running unit tests, PostgreSQL integration tests, typechecking, linting, and database migrations.

## Documentation

| Document | Contents |
| --- | --- |
| **[Local Development & Testing](docs/development.md)** | Docker Compose & native setup, tests (`TEST_DATABASE_URL`), migrations, codebase map |
| **[Configuration Reference](docs/configuration.md)** | Every backend, frontend, and Docker Compose variable with types, defaults & constraints |
| **[REST API Reference](docs/api.md)** | Complete endpoint reference, authentication, cursor pagination, validation rules & `curl` examples |
| **[Architecture & Design](docs/architecture.md)** | System design, ER database schema, image pipeline, security model & S3 storage guide |
| **[Production Deployment](docs/deployment.md)** | Single-host Docker Compose & multi-host Linux (Nginx + systemd + PostgreSQL), backups & troubleshooting |

## Production Deployment

mirriFeed ships with three production-ready deployment paths (all covered step-by-step in **[docs/deployment.md](docs/deployment.md)**):

1. **Single-host Docker Compose** ([`docker-compose.production.yml`](docker-compose.production.yml)):
   ```bash
   umask 077
   cp deploy/production.env.example .env
   # Set POSTGRES_PASSWORD and JWT_SECRET with `openssl rand -hex 32`
   docker compose -f docker-compose.production.yml up -d --build
   ```
   Place an HTTPS reverse proxy (Nginx, Caddy, or Traefik) in front of `127.0.0.1:8080`.

2. **Multi-host Linux** ([`deploy/`](deploy/README.md)):
   Separates the Nginx + static SPA proxy host, the systemd-hardened Node.js app host, and an external PostgreSQL server over a private network.

3. **GCP Cloud Run (Single Container + External PostgreSQL + S3)** ([`Dockerfile`](Dockerfile)):
   Packages the React SPA and Express API into one stateless container (`STATIC_DIR=/app/public`, `PORT=8080`, `STORAGE_DRIVER=s3`) paired with any external PostgreSQL (Neon, Supabase, Aiven, or Cloud SQL) and an S3-compatible bucket (Cloudflare R2, GCS S3-interop, or AWS S3).

## Repository Layout

```text
mirrifeed/
├── backend/                      Node.js + Express 5 + PostgreSQL API (see backend/README.md)
├── frontend/                     React + TypeScript + Vite SPA (see frontend/README.md)
├── deploy/                       Nginx, systemd, PostgreSQL & production env templates
├── docs/                         API, architecture, configuration, development & deployment docs
├── Dockerfile                    All-in-one single container (SPA + API) for Cloud Run / PaaS
├── docker-compose.yml            Local full-stack Compose setup
├── docker-compose.s3.yml         Optional MinIO override for local S3 testing
└── docker-compose.production.yml Single-host production Compose setup
```

## Security

mirriFeed takes privacy and security seriously — from EXIF/GPS stripping on uploaded photos to timing-safe authentication and hardened service units. If you discover a security vulnerability, please follow the responsible disclosure process in **[SECURITY.md](SECURITY.md)** instead of opening a public issue.

## Contributing

Contributions, bug reports, and feature ideas are welcome! Please read **[CONTRIBUTING.md](CONTRIBUTING.md)** and our **[Code of Conduct](CODE_OF_CONDUCT.md)** before getting started. See **[CHANGELOG.md](CHANGELOG.md)** for release history.

## License

mirriFeed is free software licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE) for details.
