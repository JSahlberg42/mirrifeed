# Deployment templates

| File | Host | Purpose |
| --- | --- | --- |
| [`nginx/mirrifeed.conf`](nginx/mirrifeed.conf) | proxy | Serves `frontend/dist`, proxies `/api/*` to the app host, TLS |
| [`systemd/mirrifeed-backend.service`](systemd/mirrifeed-backend.service) | app | Runs `node dist/server.js` with `/etc/mirrifeed/backend.env` |
| [`postgres/init.sql`](postgres/init.sql) | database | Creates the `mirrifeed` role and database |
| [`../backend/.env.example`](../backend/.env.example) | app | Template for `/etc/mirrifeed/backend.env` |
| [`../frontend/.env.example`](../frontend/.env.example) | build | Dev-only settings; the production build needs none |

Step-by-step instructions: see [Production deployment](../README.md#production-deployment-linux).
