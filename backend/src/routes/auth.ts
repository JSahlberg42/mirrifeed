import bcrypt from 'bcrypt';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { clearAuthCookie, currentUser, requireAuth, setAuthCookie, signToken } from '../auth.js';
import type { AppContext } from '../context.js';
import { conflict, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { serializeUser, type UserRow } from './serializers.js';

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,30}$/, 'must be 3-30 characters: letters, numbers or underscores'),
  email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(254)),
  password: z.string().min(8, 'must be at least 8 characters').max(72, 'must be at most 72 characters'),
});

const loginSchema = z.object({
  login: z.string().trim().min(1, 'is required').max(254),
  password: z.string().min(1, 'is required').max(72),
});

// Used to keep login timing constant when the user does not exist.

export function authRoutes({ config, db }: AppContext): Router {
  const router = Router();
  const dummyHash = bcrypt.hashSync('mirrifeed-timing-dummy', config.bcryptRounds);
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.authRateLimitPer15Min,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts, please try again later', code: 'rate_limited' },
  });

  router.post('/register', limiter, async (req, res) => {
    const input = parse(registerSchema, req.body);
    const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);
    let user: UserRow;
    try {
      const { rows } = await db.query<UserRow>(
        `INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)
         RETURNING id, username, email, created_at`,
        [input.username, input.email, passwordHash],
      );
      user = rows[0];
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw conflict('Username or email is already taken');
      }
      throw err;
    }
    const token = signToken(config, user);
    setAuthCookie(res, config, token);
    res.status(201).json({ user: serializeUser(user), token });
  });

  router.post('/login', limiter, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const { rows } = await db.query<UserRow & { password_hash: string }>(
      `SELECT id, username, email, created_at, password_hash FROM users
        WHERE lower(username) = lower($1) OR lower(email) = lower($1)
        LIMIT 1`,
      [input.login],
    );
    const user = rows[0];
    const ok = await bcrypt.compare(input.password, user?.password_hash ?? dummyHash);
    if (!user || !ok) throw unauthorized('Invalid username/email or password');
    const token = signToken(config, user);
    setAuthCookie(res, config, token);
    res.json({ user: serializeUser(user), token });
  });

  router.post('/logout', (_req, res) => {
    clearAuthCookie(res, config);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const { rows } = await db.query<UserRow>(
      'SELECT id, username, email, created_at FROM users WHERE id = $1',
      [currentUser(req).id],
    );
    if (!rows[0]) throw unauthorized();
    res.json({ user: serializeUser(rows[0]) });
  });

  return router;
}
