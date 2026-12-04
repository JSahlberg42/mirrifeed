# All-in-one mirriFeed image (React SPA + Node.js API in a single container).
# Ideal for GCP Cloud Run (`gcloud run deploy --source .`) and other single-container PaaS.
# Configuration comes entirely from environment variables; pair with external PostgreSQL
# and S3-compatible object storage (`STORAGE_DRIVER=s3`) for stateless deployments.

FROM node:22-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM node:22-slim AS backend-build
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    STATIC_DIR=/app/public \
    TRUST_PROXY=1 \
    UPLOAD_DIR=/var/lib/mirrifeed/uploads
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/migrations ./migrations
COPY --from=backend-build /app/backend/dist ./dist
COPY --from=frontend-build /app/frontend/dist ./public
RUN mkdir -p /var/lib/mirrifeed/uploads && chown -R node:node /var/lib/mirrifeed
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
