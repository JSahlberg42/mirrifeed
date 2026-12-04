import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { authenticate } from './auth.js';
import type { AppContext } from './context.js';
import { HttpError } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { catRoutes } from './routes/cats.js';
import { commentRoutes } from './routes/comments.js';
import { postRoutes } from './routes/posts.js';
import { tagRoutes } from './routes/tags.js';

export function createApp(ctx: AppContext): express.Express {
  const { config, db } = ctx;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  const imgSrc = ["'self'", 'data:', 'blob:'];
  if (config.storageDriver === 's3' && config.s3) {
    imgSrc.push(new URL(config.s3.publicUrl).origin);
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc,
        },
      },
    }),
  );

  const api = express.Router();

  if (config.storageDriver === 'local') {
    // Local-disk uploads. Keys are random UUIDs, so responses are immutable.
    api.use(
      '/uploads',
      express.static(config.uploadDir, {
        index: false,
        dotfiles: 'deny',
        fallthrough: false,
        immutable: true,
        maxAge: '365d',
      }),
    );
  }

  api.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: config.rateLimitPerMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests, please slow down', code: 'rate_limited' },
    }),
  );

  api.get('/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  api.use(express.json({ limit: '100kb' }));
  api.use(cookieParser());
  api.use(authenticate(config));

  api.use('/auth', authRoutes(ctx));
  api.use('/cats', catRoutes(ctx));
  api.use('/posts', postRoutes(ctx));
  api.use('/comments', commentRoutes(ctx));
  api.use('/tags', tagRoutes(ctx));

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found', 'not_found')));

  app.use('/api', api);

  if (config.staticDir) {
    const assetsDir = path.join(config.staticDir, 'assets');
    const indexHtml = path.join(config.staticDir, 'index.html');

    // Hashed Vite assets never change and must 404 (not serve index.html) when missing.
    app.use(
      '/assets',
      express.static(assetsDir, {
        index: false,
        dotfiles: 'deny',
        fallthrough: false,
        immutable: true,
        maxAge: '365d',
      }),
    );

    // Other static files (e.g. favicon.svg); index.html is handled below with no-cache.
    app.use(
      express.static(config.staticDir, {
        index: false,
        dotfiles: 'deny',
      }),
    );

    // SPA client-side routes fall back to index.html (never for /api/*).
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Image is too large (max ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB)`
          : err.message;
      res.status(status).json({ error: message, code: err.code.toLowerCase() });
      return;
    }
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({
      error: status === 500 ? 'Internal server error' : String(err.message ?? 'Request error'),
      code: status === 500 ? 'internal_error' : 'request_error',
    });
  };
  app.use(errorHandler);

  return app;
}
