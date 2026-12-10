import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().default('EnterpriseX'),
  APP_URL: z.string().default('http://localhost:3000'),
  API_BASE_URL: z.string().default('http://localhost:4000/api/v1'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  APP_CURRENCY: z.string().default('INR'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  DATABASE_SSL_CA_PATH: z.string().optional().default(''),

  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 chars'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 chars'),
  COOKIE_SECRET: z.string().min(16).default('default-cookie-secret-change-me'),
  DATA_ENCRYPTION_KEY: z.string().optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SUPABASE_PRODUCT_BUCKET: z.string().default('product-images'),
  SUPABASE_ORGANIZATION_BUCKET: z.string().default('organization-assets'),
  SUPABASE_AVATAR_BUCKET: z.string().default('staff-avatars'),
  SUPABASE_DOCUMENT_BUCKET: z.string().default('erp-documents'),
  SUPABASE_REPORT_BUCKET: z.string().default('report-exports'),
  SUPABASE_AI_BUCKET: z.string().default('ai-knowledge'),

  REDIS_URL: z.string().optional().default(''),
  QUEUE_PREFIX: z.string().default('enterprisex'),
  WORKER_MODE: z.enum(['embedded', 'standalone', 'disabled']).default('embedded'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),

  PYTHON_SERVICE_URL: z.string().default('http://localhost:8000'),
  INTERNAL_SERVICE_TOKEN: z.string().default('local-dev-internal-token-change-me'),

  BREVO_API_KEY: z.string().optional().default(''),
  EMAIL_FROM: z.string().optional().default('noreply@enterprisex.local'),
  EMAIL_FROM_NAME: z.string().default('EnterpriseX'),
  EMAIL_PROVIDER: z.string().default('brevo'),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  PAYMENT_MODE: z.string().default('test'),
  RAZORPAY_ENABLED: z.string().default('false').transform((v) => v === 'true'),

  AI_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  AI_PROVIDER: z.enum(['disabled', 'mock', 'openai_compatible', 'local']).default('disabled'),
  AI_BASE_URL: z.string().optional().default(''),
  AI_API_KEY: z.string().optional().default(''),
  AI_MODEL: z.string().optional().default('mock-erp-v1'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  AI_MAX_INPUT_TOKENS: z.coerce.number().int().positive().default(4000),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(800),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).default(1),
  AI_DAILY_REQUEST_LIMIT: z.coerce.number().int().positive().default(100),

  ENABLE_DEMO_SEED: z.string().default('false').transform((v) => v === 'true'),
  ALLOW_DEMO_CREDENTIALS: z.string().default('false').transform((v) => v === 'true'),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  if (process.env.NODE_ENV !== 'test') {
    process.exit(1);
  }
}

export const env = parsed.success
  ? parsed.data
  : (envSchema.parse({
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/enterprisex_test',
      JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || 'test-access-secret-minimum-32-chars',
      JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-minimum-32-chars',
    }) as z.infer<typeof envSchema>);
