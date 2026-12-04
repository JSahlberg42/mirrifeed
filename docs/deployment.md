# Production Deployment Guide

mirriFeed supports three first-class production topologies:

| Topology | Best for | Components |
| --- | --- | --- |
| **[Option A: Docker Compose (Single Host)](#option-a-docker-compose-single-host)** | Fast self-hosting on a single VPS or homelab server | `docker-compose.production.yml` + host HTTPS reverse proxy |
| **[Option B: Multi-Host Linux](#option-b-multi-host-linux-nginx--systemd--postgresql)** | Dedicated proxy, app, and managed/external PostgreSQL hosts | `deploy/nginx`, `deploy/systemd`, `deploy/postgres` |
| **[Option C: GCP Cloud Run (Single Container)](#option-c-gcp-cloud-run-single-container--external-postgresql--s3)** | Serverless, scale-to-zero hosting with zero server maintenance | Root `Dockerfile` (SPA + API) + external PostgreSQL + S3/R2/GCS |

All topologies follow the same security principle: **terminate TLS in front of the app** (`COOKIE_SECURE=true`) and never expose plain HTTP or PostgreSQL publicly.

---

## Option A: Docker Compose (Single Host)

**Requirements:** Docker Engine with Compose v2 and an HTTPS reverse proxy (Nginx, Caddy, Traefik, etc.) on the host.

In [`docker-compose.production.yml`](../docker-compose.production.yml):
- PostgreSQL (`db`) and the Node.js API (`backend`) have **no published host ports**.
- A one-shot `migrate` service applies database migrations before `backend` starts.
- The `frontend` nginx container binds to `127.0.0.1:8080` by default.
- Named volumes `pgdata` and `uploads` persist separately from the local development Compose project (`name: mirrifeed-production`).

### 1. Configure secrets

```bash
umask 077
cp deploy/production.env.example .env
```

Generate two **separate** random secrets and set `POSTGRES_PASSWORD` and `JWT_SECRET` in `.env`:

```bash
openssl rand -hex 32   # use for POSTGRES_PASSWORD (URL-safe hex required)
openssl rand -hex 32   # use for JWT_SECRET
```

Keep `.env` private (`chmod 600 .env`) and back it up securely.

> [!TIP]
> **Using S3-compatible storage with Docker Compose:** `docker-compose.production.yml` defaults to `STORAGE_DRIVER=local` (persisted in the `uploads` volume), and also forwards `STORAGE_DRIVER` and all `S3_*` variables from `.env` (see [`deploy/production.env.example`](../deploy/production.env.example)). Set `STORAGE_DRIVER=s3` and your bucket settings in `.env` to store media in AWS S3, Cloudflare R2, GCS, or MinIO instead of local disk.

### 2. Start the stack

```bash
docker compose -f docker-compose.production.yml up -d --build
docker compose -f docker-compose.production.yml logs -f
```

Verify the stack is healthy:

```bash
curl -f http://127.0.0.1:8080/api/health
# {"status":"ok"}
```

### 3. Configure the host HTTPS reverse proxy

Forward **all** paths (`/` and `/api/*`) to `http://127.0.0.1:8080` (or the `MIRRIFEED_BIND_ADDRESS:MIRRIFEED_PORT` configured in `.env`), preserve the `Host` header, terminate TLS, and permit request bodies of at least **12 MiB**.

> [!IMPORTANT]
> **Rate limiting behind the container nginx:** The internal `frontend` nginx container overwrites `X-Forwarded-For` with the host proxy's address. As a result, the backend's IP-based rate limiter sees all users behind the host proxy as one IP. Always enforce **per-client IP rate limits at your host HTTPS proxy** as well.

#### Example: Caddy

```caddyfile
cats.example.com {
    request_body {
        max_size 12MB
    }
    reverse_proxy 127.0.0.1:8080
}
```

#### Example: Host Nginx

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name cats.example.com;

    ssl_certificate     /etc/letsencrypt/live/cats.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cats.example.com/privkey.pem;

    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
        proxy_send_timeout 60s;
    }
}
```

If your HTTPS proxy runs on a **separate host**, set `MIRRIFEED_BIND_ADDRESS` to your private interface IP and firewall `MIRRIFEED_PORT` so only that proxy can reach it. Never expose plain HTTP publicly — `COOKIE_SECURE=true` requires HTTPS.

### 4. Upgrades, Backups & Maintenance (Docker Compose)

**Upgrade to a new release:**

```bash
git pull
docker compose -f docker-compose.production.yml up -d --build
```

The `migrate` service runs automatically before the new `backend` container starts.

**Stop the stack (preserving data):**

```bash
docker compose -f docker-compose.production.yml down
# WARNING: adding -v permanently deletes both pgdata and uploads volumes!
```

**Back up PostgreSQL and uploads together:**

```bash
# 1. Database dump
docker compose -f docker-compose.production.yml exec -T db \
  pg_dump -U mirrifeed -Fc mirrifeed > mirrifeed-db-$(date +%F).dump

# 2. Uploads volume archive
docker run --rm \
  -v mirrifeed-production_uploads:/data:ro \
  -v "$PWD":/backup \
  alpine tar czf "/backup/mirrifeed-uploads-$(date +%F).tar.gz" -C /data .
```

> [!WARNING]
> **Rotating `POSTGRES_PASSWORD`:** PostgreSQL reads `POSTGRES_PASSWORD` only when initializing an empty `pgdata` volume. Updating `.env` later will break backend connections unless you also rotate the role password inside PostgreSQL (`ALTER ROLE mirrifeed WITH PASSWORD '...';`).

---

## Option B: Multi-Host Linux (Nginx + systemd + PostgreSQL)

This topology separates public traffic, application execution, and database storage across a private network. Adjust hostnames and IP addresses to match your environment:

| Host | Example address | Runs |
| --- | --- | --- |
| Proxy host | Public IP, private `10.0.0.10` | Nginx + static SPA (`frontend/dist`) + TLS |
| App host | `10.0.0.20` | Node.js API on port `3000` (hardened systemd unit) |
| Database | `db.internal` | PostgreSQL 14+ (managed or self-hosted) |

### 1. PostgreSQL

From a machine with `psql` and superuser/admin access to the database server:

```bash
psql "host=db.internal user=postgres dbname=postgres sslmode=require" \
     -v app_password="'a-strong-password'" \
     -f deploy/postgres/init.sql
```

This creates the `mirrifeed` role and UTF-8 database and sets schema ownership for PostgreSQL 15+. On managed databases, create the role and database through your provider's console instead. Restrict network access (`pg_hba.conf` / firewall) to the app host only and require SSL.

### 2. App host (backend)

```bash
# Install Node.js 22 LTS and build tools for native modules (bcrypt, sharp)
sudo apt-get update && sudo apt-get install -y nodejs build-essential
sudo useradd --system --home /opt/mirrifeed --shell /usr/sbin/nologin mirrifeed

# Clone repository and build backend
sudo mkdir -p /opt/mirrifeed && sudo chown "$USER" /opt/mirrifeed
git clone https://github.com/JSahlberg42/mirrifeed.git /opt/mirrifeed
cd /opt/mirrifeed/backend
npm ci
npm run build
npm prune --omit=dev

# Create restricted environment file
sudo mkdir -p /etc/mirrifeed
sudo install -m 640 -o root -g mirrifeed .env.example /etc/mirrifeed/backend.env
sudoedit /etc/mirrifeed/backend.env
```

In `/etc/mirrifeed/backend.env`, configure at minimum:
- `DATABASE_URL=postgres://mirrifeed:PASSWORD@db.internal:5432/mirrifeed?sslmode=require`
- `JWT_SECRET` (output of `openssl rand -base64 48`)
- `HOST=10.0.0.20`
- `TRUST_PROXY=10.0.0.10`
- `UPLOAD_DIR=/var/lib/mirrifeed/uploads`

Run database migrations and enable the hardened systemd service:

```bash
# Apply schema migrations (node-pg-migrate is a runtime dependency)
sudo bash -c 'set -a; . /etc/mirrifeed/backend.env; set +a; npm run migrate:up'

# Install and start systemd service (creates /var/lib/mirrifeed via StateDirectory=)
sudo cp ../deploy/systemd/mirrifeed-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mirrifeed-backend

# Verify health and logs
curl -f http://10.0.0.20:3000/api/health   # {"status":"ok"}
journalctl -u mirrifeed-backend -f
```

Firewall port `3000` so only the proxy host can connect:

```bash
sudo ufw allow from 10.0.0.10 to any port 3000 proto tcp
```

> [!TIP]
> **Standalone backend container:** The API is a plain `node dist/server.js` process configured strictly via environment variables. You can also deploy [`backend/Dockerfile`](../backend/Dockerfile) standalone by mounting a persistent volume at `UPLOAD_DIR` and running `npm run migrate:up` before startup.

### 3. Proxy host (frontend + Nginx)

Build the static SPA (on the proxy host or in CI):

```bash
cd frontend
npm ci
npm run build
sudo mkdir -p /var/www/mirrifeed
sudo rsync -a --delete dist/ /var/www/mirrifeed/
```

Install Nginx and configure the site template:

```bash
sudo apt-get install -y nginx certbot
sudo cp deploy/nginx/mirrifeed.conf /etc/nginx/sites-available/mirrifeed.conf
sudoedit /etc/nginx/sites-available/mirrifeed.conf   # set server_name and upstream IP
sudo ln -s /etc/nginx/sites-available/mirrifeed.conf /etc/nginx/sites-enabled/
```

Provision a Let's Encrypt certificate (on first run, temporarily comment out the `listen 443` server block and reload Nginx):

```bash
sudo mkdir -p /var/www/letsencrypt
sudo certbot certonly --webroot -w /var/www/letsencrypt -d cats.example.com
# Re-enable the 443 server block in mirrifeed.conf
sudo nginx -t && sudo systemctl reload nginx
```

[`deploy/nginx/mirrifeed.conf`](../deploy/nginx/mirrifeed.conf):
- Serves `/` from `/var/www/mirrifeed` with SPA fallback to `index.html` (`Cache-Control: no-cache`).
- Caches hashed `/assets/` for 1 year (`immutable`).
- Proxies `/api/` (including `/api/uploads/`) to the app host while overwriting `X-Forwarded-For` with `$remote_addr` so clients cannot spoof IPs for rate limiting.
- Sets security headers (`HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`).

Using **Traefik** or another proxy works identically: route `PathPrefix(/api)` to `http://10.0.0.20:3000`, route all other paths to the static `frontend/dist` files with an `index.html` fallback, and allow request bodies of at least `MAX_UPLOAD_MB + 2` MiB.

### 4. Upgrades & Backups (Multi-Host Linux)

**Upgrade:**

```bash
# App host
cd /opt/mirrifeed && git pull
cd backend && npm ci && npm run build && npm prune --omit=dev
sudo bash -c 'set -a; . /etc/mirrifeed/backend.env; set +a; npm run migrate:up'
sudo systemctl restart mirrifeed-backend

# Proxy host
cd /path/to/mirrifeed && git pull
cd frontend && npm ci && npm run build
sudo rsync -a --delete dist/ /var/www/mirrifeed/
```

**Backups:** Always back up PostgreSQL (`pg_dump -Fc`) and `UPLOAD_DIR` (`/var/lib/mirrifeed/uploads`) together — database rows reference uploaded image files by key.

---

## Option C: GCP Cloud Run (Single Container + External PostgreSQL + S3)

The root [`Dockerfile`](../Dockerfile) packages **both the compiled React SPA and the Express API into a single stateless container** (`STATIC_DIR=/app/public`, `PORT=8080`, `TRUST_PROXY=1`). Because Cloud Run's local filesystem is ephemeral and not shared across instances, pair it with an **external PostgreSQL** database and **S3-compatible object storage** (`STORAGE_DRIVER=s3`).

### Prerequisites

1. **External PostgreSQL (14+):** Any managed PostgreSQL reachable over TLS (`?sslmode=require`) works out of the box — including free-tier serverless providers (**Neon**, **Supabase**, **Aiven**) or **GCP Cloud SQL**.
2. **S3-compatible object storage bucket** with **public read access** configured for serving uploaded images:
   - **Cloudflare R2** (generous free tier, zero egress fees) — enable a custom domain or `r2.dev` public URL, and create an R2 API token (`S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`).
   - **Google Cloud Storage (S3 interoperability)** — create a public-read bucket, enable Interoperability in Cloud Storage settings, generate an HMAC key, and set `S3_ENDPOINT=https://storage.googleapis.com`, `S3_REGION=auto`, `S3_FORCE_PATH_STYLE=true`, `S3_PUBLIC_URL=https://storage.googleapis.com/<bucket>`.
   - **AWS S3** — create a bucket behind CloudFront (or public read policy), omit `S3_ENDPOINT`, and set `S3_REGION` and `S3_PUBLIC_URL`.
3. **Google Cloud CLI (`gcloud`)** authenticated with Cloud Run, Artifact Registry, Cloud Build, and Secret Manager enabled.

### 1. Build and push the all-in-one container image

```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="europe-north1"
export IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/mirrifeed/app:latest"

# One-time: create an Artifact Registry repository
gcloud artifacts repositories create mirrifeed \
  --repository-format=docker \
  --location="${REGION}"

# Build the root Dockerfile (frontend + backend in one container) and push
gcloud builds submit --tag "${IMAGE}" .
```

### 2. Store secrets in Secret Manager

Store sensitive credentials in Secret Manager rather than plaintext environment variables:

```bash
printf '%s' "postgres://user:pass@host:5432/mirrifeed?sslmode=require" \
  | gcloud secrets create mirrifeed-database-url --data-file=-

openssl rand -hex 32 | tr -d '\n' \
  | gcloud secrets create mirrifeed-jwt-secret --data-file=-

printf '%s' "YOUR_S3_ACCESS_KEY_ID" \
  | gcloud secrets create mirrifeed-s3-access-key-id --data-file=-

printf '%s' "YOUR_S3_SECRET_ACCESS_KEY" \
  | gcloud secrets create mirrifeed-s3-secret-access-key --data-file=-
```

Grant your Cloud Run runtime service account the `roles/secretmanager.secretAccessor` role on those secrets.

### 3. Run database migrations via a Cloud Run Job

The all-in-one image includes `migrations/` and `node-pg-migrate`, so you can run migrations cleanly as a Cloud Run Job before deploying (and before every upgrade):

```bash
gcloud run jobs create mirrifeed-migrate \
  --image="${IMAGE}" \
  --region="${REGION}" \
  --command="npm" \
  --args="run,migrate:up" \
  --set-secrets="DATABASE_URL=mirrifeed-database-url:latest" \
  --max-retries=1

gcloud run jobs execute mirrifeed-migrate --region="${REGION}" --wait
```

### 4. Deploy the Cloud Run Service

Example using **Cloudflare R2** (adjust `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, and `S3_PUBLIC_URL` for GCS or AWS S3 — see [Configuration Reference](configuration.md#s3-compatible-storage-variables-storage_drivers3)):

```bash
gcloud run deploy mirrifeed \
  --image="${IMAGE}" \
  --region="${REGION}" \
  --platform=managed \
  --allow-unauthenticated \
  --port=8080 \
  --memory=512Mi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=5 \
  --set-env-vars="NODE_ENV=production,COOKIE_SECURE=true,TRUST_PROXY=1,STORAGE_DRIVER=s3,S3_BUCKET=mirrifeed-media,S3_REGION=auto,S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com,S3_PUBLIC_URL=https://media.example.com,S3_FORCE_PATH_STYLE=false,DATABASE_POOL_MAX=5" \
  --set-secrets="DATABASE_URL=mirrifeed-database-url:latest,JWT_SECRET=mirrifeed-jwt-secret:latest,S3_ACCESS_KEY_ID=mirrifeed-s3-access-key-id:latest,S3_SECRET_ACCESS_KEY=mirrifeed-s3-secret-access-key:latest"
```

> [!TIP]
> **Database connection pools on serverless:** Keep `DATABASE_POOL_MAX` modest (e.g., `5`) and cap `--max-instances` so `max-instances × DATABASE_POOL_MAX` stays safely below your PostgreSQL provider's connection limit (or use your provider's built-in PgBouncer pooler URL for `DATABASE_URL` and the direct connection URL for the migration job).

### 5. Operational Notes & Upgrades (Cloud Run)

- **HTTPS & cookies:** Cloud Run enforces HTTPS automatically via Google Front End, so `COOKIE_SECURE=true` and `TRUST_PROXY=1` work out of the box.
- **Upload limit:** Cloud Run's HTTP/1.1 request body limit is **32 MiB**, which comfortably accommodates the default `MAX_UPLOAD_MB=10`.
- **Content Security Policy:** Express automatically includes the origin of `S3_PUBLIC_URL` (plus `blob:` for local file previews) in Helmet's `Content-Security-Policy` `img-src` directive.
- **Rate limiting:** Express's built-in rate limiter uses an in-memory store per Cloud Run instance. For strict global rate limiting across multiple instances, place **Cloud Armor** in front of Cloud Run (via an External Application Load Balancer) or configure edge rate limits on Cloudflare.
- **Health probes:** Configure Cloud Run startup/liveness HTTP probes on `/api/health` (port `8080`) if desired.
- **Upgrading to a new release:**
  ```bash
  git pull
  gcloud builds submit --tag "${IMAGE}" .
  gcloud run jobs update mirrifeed-migrate --image="${IMAGE}" --region="${REGION}"
  gcloud run jobs execute mirrifeed-migrate --region="${REGION}" --wait
  gcloud run deploy mirrifeed --image="${IMAGE}" --region="${REGION}"
  ```

---

## Pre-Launch Checklist

- [ ] `JWT_SECRET` is a unique, cryptographically random string of at least 32 characters.
- [ ] `COOKIE_SECURE=true` and all public traffic is served over HTTPS.
- [ ] `TRUST_PROXY` matches your exact proxy topology (`1` on Cloud Run, proxy IP on Linux, never wide open if directly reachable).
- [ ] PostgreSQL and (in non-Cloud-Run setups) backend port `3000` are unreachable from the public internet.
- [ ] Reverse proxy body limit (`client_max_body_size`) is at least `MAX_UPLOAD_MB + 2` MiB.
- [ ] When using `STORAGE_DRIVER=s3`, bucket public read access is configured for `S3_PUBLIC_URL` and static keys are stored in a secrets manager.
- [ ] Automated backups cover **both** PostgreSQL and `UPLOAD_DIR` (or bucket versioning/replication on S3).

---

## Troubleshooting

| Symptom | Likely cause & fix |
| --- | --- |
| Login succeeds (`200`), then immediately appears logged out | `COOKIE_SECURE=true` while accessing over plain `http://`. Terminate TLS at the reverse proxy or set `COOKIE_SECURE=false` for local HTTP-only testing. |
| Image upload fails with `413 Request Entity Too Large` | Reverse proxy `client_max_body_size` (or container nginx `12m` limit) is smaller than the uploaded image + multipart overhead. |
| Uploaded S3 images return `403` / fail to load in browser | Verify your bucket allows public `GET` at `S3_PUBLIC_URL`, and confirm `S3_PUBLIC_URL` matches the exact host browsers fetch from (its origin is automatically added to CSP `img-src`). |
| S3 upload fails with `403 SignatureDoesNotMatch` or DNS error | For MinIO, Garage, or GCS S3-interop, set `S3_FORCE_PATH_STYLE=true` and verify `S3_ENDPOINT` and `S3_REGION` match your provider. |
| All users hit `429 Too Many Requests` at once | `TRUST_PROXY` is misconfigured or requests pass through the container nginx without host-level per-IP rate limiting. Check `TRUST_PROXY` and proxy `X-Forwarded-For` headers. |
| Backend fails to start with database authentication error after editing `.env` | PostgreSQL only sets `POSTGRES_PASSWORD` on first volume creation. Rotate the password in PostgreSQL to match `.env`. |
| Backend refuses to start with `Invalid configuration` | Missing `DATABASE_URL`, `JWT_SECRET` (< 32 chars), or required `S3_*` variables when `STORAGE_DRIVER=s3`. Check your env file or Cloud Run secrets. |
