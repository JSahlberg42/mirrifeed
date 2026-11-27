import path from 'node:path';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(10),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN_DAYS: z.coerce.number().int().min(1).default(7),
  COOKIE_SECURE: booleanString.optional(),
  TRUST_PROXY: z.string().default('loopback'),
  STORAGE_DRIVER: z.enum(['local']).default('local'),
  UPLOAD_DIR: z.string().default('./uploads'),
  PUBLIC_UPLOAD_PATH: z.string().default('/api/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(10),
  IMAGE_MAX_DIMENSION: z.coerce.number().int().min(256).max(8192).default(1600),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_PER_15_MIN: z.coerce.number().int().min(1).default(30),
});

export type Config = {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  databaseUrl: string;
  databasePoolMax: number;
  jwtSecret: string;
  jwtExpiresInDays: number;
  cookieSecure: boolean;
  trustProxy: boolean | number | string;
  storageDriver: 'local';
  uploadDir: string;
  publicUploadPath: string;
  maxUploadBytes: number;
  imageMaxDimension: number;
  bcryptRounds: number;
  rateLimitPerMinute: number;
  authRateLimitPer15Min: number;
};

function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  const e = result.data;
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    databasePoolMax: e.DATABASE_POOL_MAX,
    jwtSecret: e.JWT_SECRET,
    jwtExpiresInDays: e.JWT_EXPIRES_IN_DAYS,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    storageDriver: e.STORAGE_DRIVER,
    uploadDir: path.resolve(e.UPLOAD_DIR),
    publicUploadPath: e.PUBLIC_UPLOAD_PATH.replace(/\/+$/, ''),
    maxUploadBytes: Math.floor(e.MAX_UPLOAD_MB * 1024 * 1024),
    imageMaxDimension: e.IMAGE_MAX_DIMENSION,
    bcryptRounds: e.BCRYPT_ROUNDS,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    authRateLimitPer15Min: e.AUTH_RATE_LIMIT_PER_15_MIN,
  };
}
