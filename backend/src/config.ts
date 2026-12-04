import path from 'node:path';
import { z } from 'zod';

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());

const optionalHttpUrl = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith('http://') || u.startsWith('https://'), 'must be an http(s) URL')
    .optional(),
);

const booleanString = z.preprocess(
  emptyToUndefined,
  z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
);

const KEY_PREFIX_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    STATIC_DIR: optionalString,
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(10),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN_DAYS: z.coerce.number().int().min(1).default(7),
    COOKIE_SECURE: booleanString,
    TRUST_PROXY: z.string().default('loopback'),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().default('./uploads'),
    PUBLIC_UPLOAD_PATH: z.string().default('/api/uploads'),
    S3_BUCKET: optionalString,
    S3_REGION: optionalString,
    S3_ENDPOINT: optionalHttpUrl,
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,
    S3_FORCE_PATH_STYLE: booleanString,
    S3_PUBLIC_URL: optionalHttpUrl,
    S3_KEY_PREFIX: optionalString,
    MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(10),
    IMAGE_MAX_DIMENSION: z.coerce.number().int().min(256).max(8192).default(1600),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    AUTH_RATE_LIMIT_PER_15_MIN: z.coerce.number().int().min(1).default(30),
  })
  .superRefine((e, ctx) => {
    if (e.STORAGE_DRIVER !== 's3') return;
    if (!e.S3_BUCKET) {
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'is required when STORAGE_DRIVER=s3' });
    }
    if (!e.S3_REGION) {
      ctx.addIssue({ code: 'custom', path: ['S3_REGION'], message: 'is required when STORAGE_DRIVER=s3' });
    }
    if (!e.S3_PUBLIC_URL) {
      ctx.addIssue({ code: 'custom', path: ['S3_PUBLIC_URL'], message: 'is required when STORAGE_DRIVER=s3' });
    }
    if (Boolean(e.S3_ACCESS_KEY_ID) !== Boolean(e.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: [e.S3_ACCESS_KEY_ID ? 'S3_SECRET_ACCESS_KEY' : 'S3_ACCESS_KEY_ID'],
        message: 'must be set together with the matching S3 credential variable',
      });
    }
    if (e.S3_KEY_PREFIX) {
      const normalized = e.S3_KEY_PREFIX.replace(/^\/+|\/+$/g, '');
      if (normalized.length > 0 && !KEY_PREFIX_PATTERN.test(normalized)) {
        ctx.addIssue({
          code: 'custom',
          path: ['S3_KEY_PREFIX'],
          message: 'must contain only path segments of letters, numbers, underscores or hyphens',
        });
      }
    }
  });

export type S3Config = {
  bucket: string;
  region: string;
  publicUrl: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
  keyPrefix?: string;
};

export type Config = {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  staticDir?: string;
  databaseUrl: string;
  databasePoolMax: number;
  jwtSecret: string;
  jwtExpiresInDays: number;
  cookieSecure: boolean;
  trustProxy: boolean | number | string;
  storageDriver: 'local' | 's3';
  uploadDir: string;
  publicUploadPath: string;
  s3?: S3Config;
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
  const s3KeyPrefix = e.S3_KEY_PREFIX?.replace(/^\/+|\/+$/g, '') || undefined;
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    staticDir: e.STATIC_DIR ? path.resolve(e.STATIC_DIR) : undefined,
    databaseUrl: e.DATABASE_URL,
    databasePoolMax: e.DATABASE_POOL_MAX,
    jwtSecret: e.JWT_SECRET,
    jwtExpiresInDays: e.JWT_EXPIRES_IN_DAYS,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    storageDriver: e.STORAGE_DRIVER,
    uploadDir: path.resolve(e.UPLOAD_DIR),
    publicUploadPath: e.PUBLIC_UPLOAD_PATH.replace(/\/+$/, ''),
    s3:
      e.STORAGE_DRIVER === 's3'
        ? {
            bucket: e.S3_BUCKET!,
            region: e.S3_REGION!,
            publicUrl: e.S3_PUBLIC_URL!.replace(/\/+$/, ''),
            endpoint: e.S3_ENDPOINT,
            accessKeyId: e.S3_ACCESS_KEY_ID,
            secretAccessKey: e.S3_SECRET_ACCESS_KEY,
            forcePathStyle: e.S3_FORCE_PATH_STYLE ?? false,
            keyPrefix: s3KeyPrefix,
          }
        : undefined,
    maxUploadBytes: Math.floor(e.MAX_UPLOAD_MB * 1024 * 1024),
    imageMaxDimension: e.IMAGE_MAX_DIMENSION,
    bcryptRounds: e.BCRYPT_ROUNDS,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    authRateLimitPer15Min: e.AUTH_RATE_LIMIT_PER_15_MIN,
  };
}
