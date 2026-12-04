import 'dotenv/config';
import path from 'path';
import { z } from 'zod';

const EnvSchema = z.object({
  TEST_ENV: z.enum(['local', 'staging', 'prod-readonly']).default('local'),
  BASE_URL: z.string().url().default('http://127.0.0.1:4100'),
  JWT_SECRET: z.string().min(8).default('finpay-local-dev-secret-change-in-ci'),
  DB_PATH: z.string().default('mock-api/data/ledger.sqlite'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  RESOLVED_DB_PATH: path.resolve(process.cwd(), parsed.data.DB_PATH),
  IS_READ_ONLY: parsed.data.TEST_ENV === 'prod-readonly',
};

export function assertWriteAllowed(action: string): void {
  if (env.IS_READ_ONLY) {
    throw new Error(`Blocked write operation (${action}) while TEST_ENV=prod-readonly`);
  }
}
