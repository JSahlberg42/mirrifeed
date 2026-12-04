# Changelog

All notable changes to **mirriFeed** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Built-in S3-compatible object storage driver (`STORAGE_DRIVER=s3` via `@aws-sdk/client-s3`), supporting AWS S3, Cloudflare R2, Google Cloud Storage S3 interoperability, and MinIO (`S3_BUCKET`, `S3_REGION`, `S3_PUBLIC_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `S3_KEY_PREFIX`).
- Docker Compose S3 support: `STORAGE_DRIVER` and `S3_*` pass-through in `docker-compose.yml` and `docker-compose.production.yml`, plus an optional `docker-compose.s3.yml` MinIO override for local offline S3 testing.
- Single-container Cloud Run / PaaS support: optional Express static SPA serving (`STATIC_DIR`), automatic CSP `img-src` allowlisting for `S3_PUBLIC_URL` and `blob:` upload previews, root all-in-one `Dockerfile`, and root `.dockerignore`.
- Dedicated documentation suite under `docs/` covering the REST API, architecture, configuration, local development, and production deployment (including GCP Cloud Run + external PostgreSQL + S3).
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) running backend typechecks, unit tests, PostgreSQL integration tests, frontend linting/builds, and Docker image verification.
- Open-source community files: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `.editorconfig`, `backend/README.md`, issue forms, and a pull request template.

### Changed
- Reorganized root `README.md` into a concise landing page with architecture diagram, quick start, badges, and documentation hub.
- Updated `deploy/README.md` and `frontend/README.md` with complete script/template indexes.

## [1.0.0] - 2026-12-04

### Added
- Full-stack MVP: React 19 + TypeScript + Vite mobile-first SPA and Node.js + Express 5 + PostgreSQL REST API.
- User registration and login (username or email) with `bcrypt` hashing, constant-time login mitigation, and JWT authentication via `HttpOnly` cookies or `Authorization: Bearer` headers.
- Multi-cat profile management (name, breed, bio, `400×400` WebP avatar) with per-cat galleries and race-safe transactional deletion.
- Photo upload pipeline using `multer` and `sharp` (JPEG/PNG/WebP validation, EXIF auto-orientation, resizing, WebP re-encoding, and EXIF/GPS metadata stripping).
- Keyset-paginated chronological feed, `#hashtag` extraction and filtering, popular tags endpoint, Purr reaction toggles, and comments.
- Pluggable `StorageAdapter` interface with a path-traversal-safe `LocalDiskStorage` implementation.
- Local (`docker-compose.yml`) and single-host production (`docker-compose.production.yml`) Docker Compose stacks plus multi-host Linux deployment templates (`deploy/`).
- Unit and PostgreSQL integration test suites (`vitest` + `supertest`).
- Dependabot configuration for backend and frontend npm dependencies.

### Security
- Prevented clear-text logging of sensitive startup/configuration error details in `backend/src/server.ts`.

[Unreleased]: https://github.com/JSahlberg42/mirrifeed/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/JSahlberg42/mirrifeed/releases/tag/v1.0.0
