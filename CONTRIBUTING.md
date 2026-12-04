# Contributing to mirriFeed

Thank you for your interest in contributing to **mirriFeed**! Whether you are fixing a bug, improving documentation, adding tests, or proposing a new feature, your help is welcome.

Please review our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

---

## Getting Started

1. **Fork** the repository and clone your fork locally:
   ```bash
   git clone https://github.com/<your-username>/mirrifeed.git
   cd mirrifeed
   ```
2. Follow the **[Local Development & Testing Guide](docs/development.md)** to set up Node.js 22 LTS and PostgreSQL 14+ (or Docker Compose).
3. Create a descriptive branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```

---

## Development Conventions

### Backend (`backend/`)

- **TypeScript & ESM:** Backend code uses strict TypeScript with native ESM (`"type": "module"`). Relative imports must include the `.js` extension (e.g., `import { loadConfig } from './config.js';`).
- **Validation:** Validate all incoming route params, query parameters, and request bodies with Zod via `parse()` in [`backend/src/lib/validate.ts`](backend/src/lib/validate.ts).
- **SQL & Transactions:** Always use parameterized queries (`$1`, `$2`, ...). Use `withTransaction()` for multi-statement writes that must commit atomically.
- **Database Migrations:**
  - Create migrations with `npm run migrate:create -- <descriptive-name>`.
  - Include both `-- Up Migration` and `-- Down Migration` sections.
  - Never modify an already-released migration file.
- **Storage & Images:** Route all media writes and deletes through the `StorageAdapter` interface, and process uploaded images through `processImage()` so EXIF/GPS metadata is always stripped.
- **Logging:** Never log secrets, passwords, tokens, raw `DATABASE_URL`s, or sensitive user input.

### Frontend (`frontend/`)

- **Same-origin API:** All API requests must go through [`frontend/src/api.ts`](frontend/src/api.ts) using relative `/api/...` paths so no API host is baked into the bundle.
- **Linting:** Keep `npm run lint` (`oxlint`) and `npm run typecheck` warning- and error-free.
- **Mobile-first UI:** Ensure UI changes work cleanly on small viewports as well as desktop browsers, with semantic HTML and accessible labels.

### Documentation

- Update relevant files in [`docs/`](docs/) whenever you add or change API routes, environment variables, database tables, or deployment behavior.

---

## Verification Checklist

Before opening a pull request, run all checks locally:

```bash
# Backend
cd backend
npm run typecheck
npm run build
TEST_DATABASE_URL=postgres://mirri:mirri@localhost:5432/mirrifeed_test npm test

# Frontend
cd ../frontend
npm run typecheck
npm run lint
npm run build
```

---

## Submitting a Pull Request

1. Keep pull requests focused on a single concern (avoid mixing unrelated refactors with feature work).
2. Add or update unit tests (`backend/test/lib.test.ts`) and/or API integration tests (`backend/test/api.test.ts`) for behavioral changes.
3. Fill out the pull request template clearly, explaining **what** changed, **why**, and **how** you tested it.
4. Ensure CI passes on your PR.

---

## Reporting Issues

- **Bugs & feature requests:** Use the [GitHub issue templates](https://github.com/JSahlberg42/mirrifeed/issues/new/choose).
- **Security vulnerabilities:** Please do **not** open a public issue; follow [SECURITY.md](SECURITY.md) instead.

---

## Licensing

By contributing to mirriFeed, you agree that your contributions will be licensed under the **GNU General Public License v3.0** ([LICENSE](LICENSE)).
