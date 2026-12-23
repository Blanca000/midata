import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: false });

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:4200'),
  DATA_DIR: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('8h'),
});

const parsed = baseEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Variables de entorno inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export interface AppEnv {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  CORS_ORIGIN: string;
  DATA_DIR: string;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
}

export const env: AppEnv = {
  NODE_ENV: parsed.data.NODE_ENV,
  PORT: parsed.data.PORT,
  CORS_ORIGIN: parsed.data.CORS_ORIGIN,
  DATA_DIR: parsed.data.DATA_DIR?.trim() ?? '',
  DATABASE_URL: parsed.data.DATABASE_URL?.trim() ?? '',
  JWT_SECRET: parsed.data.JWT_SECRET?.trim() ?? '',
  JWT_EXPIRES_IN: parsed.data.JWT_EXPIRES_IN,
};

export function configureEnv(overrides: Partial<AppEnv>): void {
  Object.assign(env, overrides);
}
