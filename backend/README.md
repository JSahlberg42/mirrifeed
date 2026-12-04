# mirriFeed Backend

Node.js + TypeScript + Express 5 REST API backed by PostgreSQL and `sharp` for image processing.

For full documentation, see:
- [Local Development & Testing](../docs/development.md)
- [Configuration Reference](../docs/configuration.md)
- [REST API Reference](../docs/api.md)
- [Architecture & Design](../docs/architecture.md)

## Quick Commands

```bash
npm install
cp .env.example .env            # configure DATABASE_URL and JWT_SECRET
npm run migrate:up              # apply SQL migrations
npm run dev                     # start watch server on http://127.0.0.1:3000
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Run `src/server.ts` with `tsx watch` (loads `.env` if present) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Start compiled server (`node dist/server.js`) |
| `npm run typecheck` | Typecheck both `src/` and `test/` |
| `npm test` | Run Vitest unit tests (set `TEST_DATABASE_URL` to also run PostgreSQL API integration tests) |
| `npm run migrate:up` | Apply pending SQL migrations in `migrations/` |
| `npm run migrate:down` | Roll back the last migration |
| `npm run migrate:create -- <name>` | Create a new SQL migration file |
