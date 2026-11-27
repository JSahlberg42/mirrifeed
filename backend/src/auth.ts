import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Config } from './config.js';
import { unauthorized } from './lib/errors.js';

export const AUTH_COOKIE = 'mirri_token';

export interface AuthUser {
  id: string;
  username: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(config: Config, user: AuthUser): string {
  return jwt.sign({ username: user.username }, config.jwtSecret, {
    subject: user.id,
    expiresIn: `${config.jwtExpiresInDays}d`,
    algorithm: 'HS256',
  });
}

export function setAuthCookie(res: Response, config: Config, token: string): void {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/api',
    maxAge: config.jwtExpiresInDays * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(res: Response, config: Config): void {
  res.clearCookie(AUTH_COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/api' });
}

function readToken(req: Request): string | undefined {
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim();
  const cookie = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE];
  return typeof cookie === 'string' && cookie.length > 0 ? cookie : undefined;
}

/** Populates `req.user` when a valid JWT is present (Authorization header or HTTP-only cookie). */
export function authenticate(config: Config) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = readToken(req);
    if (token) {
      try {
        const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
        if (typeof payload === 'object' && payload.sub && typeof payload.username === 'string') {
          req.user = { id: payload.sub, username: payload.username };
        }
      } catch {
        // Invalid/expired tokens are treated as anonymous requests.
      }
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

/** Returns the authenticated user or throws 401 (for use inside handlers after requireAuth). */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
