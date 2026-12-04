# Deployment Templates

Production configuration templates for both single-host Docker Compose and multi-host Linux deployments.

| File | Target | Purpose |
| --- | --- | --- |
| [`production.env.example`](production.env.example) | Single-host Compose | Template for root `.env` used by [`docker-compose.production.yml`](../docker-compose.production.yml) |
| [`nginx/mirrifeed.conf`](nginx/mirrifeed.conf) | Proxy host | Serves `frontend/dist`, proxies `/api/*` to the app host, TLS & security headers |
| [`systemd/mirrifeed-backend.service`](systemd/mirrifeed-backend.service) | App host | Hardened systemd unit running `node dist/server.js` with `/etc/mirrifeed/backend.env` |
| [`postgres/init.sql`](postgres/init.sql) | Database host | One-time bootstrap creating the `mirrifeed` role, UTF-8 database, and schema ownership |
| [`../backend/.env.example`](../backend/.env.example) | App host | Template for `/etc/mirrifeed/backend.env` (or local `backend/.env`) |
| [`../frontend/.env.example`](../frontend/.env.example) | Dev only | Optional Vite dev proxy target; production builds require no environment variables |

For step-by-step installation, TLS setup, upgrades, backups, and troubleshooting, see the **[Production Deployment Guide](../docs/deployment.md)**.
