import 'dotenv/config';
import { z } from 'zod';

const booleanish = z
  .union([z.boolean(), z.string()])
  .transform((value) => (typeof value === 'boolean' ? value : ['true', '1', 'yes', 'on'].includes(value.toLowerCase())));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: z.string().default('redis://127.0.0.1:6379/0'),
    JWT_ACCESS_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    ENCRYPTION_KEY: z.string().min(16).optional(),
    JWT_ACCESS_EXPIRES_IN: z.string().default('12h'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    APP_URL: z.string().optional(),
    FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
    COOKIE_SECURE: booleanish.default(false),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
        if (env[key].length < 32) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} must be at least 32 characters in production` });
        }
      }
      if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['JWT_REFRESH_SECRET'], message: 'Access and refresh secrets must differ' });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const REQUIRED_ORIGINS = [
  'https://scalixdesk.scalixweb.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
];

export const env = {
  ...parsed.data,
  corsOrigins: [
    ...new Set([
      ...parsed.data.CORS_ORIGIN.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      ...REQUIRED_ORIGINS,
    ]),
  ],
  appUrl: (parsed.data.APP_URL || parsed.data.CORS_ORIGIN.split(',')[0]?.trim() || 'http://localhost:5173').replace(/\/$/, ''),
  encryptionKey: parsed.data.ENCRYPTION_KEY || parsed.data.JWT_REFRESH_SECRET,
  firebaseServiceAccountJson: parsed.data.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || null,
  isProduction: parsed.data.NODE_ENV === 'production',
};

export type Env = typeof env;
