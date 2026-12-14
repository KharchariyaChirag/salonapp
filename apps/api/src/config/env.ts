import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

let loaded = false;

export function loadEnvFiles(): void {
  if (loaded) return;
  loaded = true;
  for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_ORIGIN: z.string().default('http://localhost:3000'),
  SHOP_ORIGIN: z.string().default('http://localhost:3002'),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  SESSION_COOKIE_NAME: z.string().default('salonlive_sid'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  UPLOAD_DIR: z.string().min(1).default(resolve(process.cwd(), 'uploads')),
  DEV_SEED_PASSWORD: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function getEnv(): AppEnv {
  loadEnvFiles();
  const isProd = process.env.NODE_ENV === 'production';

  const raw = {
    NODE_ENV: process.env.NODE_ENV,
    LOG_LEVEL: process.env.LOG_LEVEL,
    API_HOST: process.env.API_HOST,
    API_PORT: process.env.API_PORT,
    APP_ORIGIN: process.env.APP_ORIGIN,
    SHOP_ORIGIN: process.env.SHOP_ORIGIN,
    DATABASE_URL:
      process.env.DATABASE_URL ??
      (isProd
        ? undefined
        : 'mysql://salonlive_app:dev_change_me_only@127.0.0.1:3306/salonlive_dev'),
    SESSION_SECRET:
      process.env.SESSION_SECRET ??
      (isProd ? undefined : 'dev_only_replace_with_at_least_32_random_characters_12345'),
    SESSION_COOKIE_NAME: process.env.SESSION_COOKIE_NAME,
    SESSION_TTL_HOURS: process.env.SESSION_TTL_HOURS,
    UPLOAD_DIR: process.env.UPLOAD_DIR,
    DEV_SEED_PASSWORD: process.env.DEV_SEED_PASSWORD,
  };

  return EnvSchema.parse(raw);
}
