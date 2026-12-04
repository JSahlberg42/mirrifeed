# mirriFeed Frontend

Mobile-first React 19 + TypeScript + Vite single-page application. All API requests target relative `/api/...` paths so the compiled static bundle needs zero runtime configuration and works without CORS behind a reverse proxy.

For full documentation, see:
- [Local Development & Testing](../docs/development.md)
- [Configuration Reference](../docs/configuration.md)
- [Production Deployment](../docs/deployment.md)

## Quick Commands

```bash
npm install
npm run dev        # http://localhost:5173 (proxies /api to VITE_DEV_API_TARGET)
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with `/api` proxy (default `http://127.0.0.1:3000`) |
| `npm run typecheck` | Run TypeScript project checks (`tsc -b`) |
| `npm run lint` | Run `oxlint` static analysis |
| `npm run build` | Typecheck and output production static files to `dist/` |
| `npm run preview` | Preview the production `dist/` bundle locally |

## Dev Configuration

Copy [`.env.example`](.env.example) to `.env` if your backend is not running on `http://127.0.0.1:3000`:

```dotenv
VITE_DEV_API_TARGET=http://127.0.0.1:3000
```
