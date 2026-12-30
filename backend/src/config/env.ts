import dotenv from 'dotenv';
import { z } from 'zod';

const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
if (!isTest) {
  dotenv.config();
}

const vercelPublicHost =
  process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const defaultCallbackUrl = vercelPublicHost
  ? `https://${vercelPublicHost.replace(/^https?:\/\//, '')}/api/payments/mpesa/callback`
  : 'http://localhost:4000/api/payments/mpesa/callback';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .default(
      isTest
        ? 'postgresql://victoria:test_only@localhost:5433/victoria_butchery_test'
        : ''
    ),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters')
    .default(isTest ? 'vitest-only-ephemeral-secret-key-min-32-chars' : ''),
  JWT_EXPIRES_IN: z.string().default('12h'),
  COOKIE_NAME: z.string().default('vb_session'),
  MFA_ENFORCE_PRIVILEGED_ROLES: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? !isTest : v === 'true')),
  APPROVAL_PO_THRESHOLD_KES: z.coerce.number().positive().default(250000),
  APPROVAL_WASTAGE_THRESHOLD_KG: z.coerce.number().positive().default(15),
  CREDIT_HARD_LOCK_OVERDUE_DAYS: z.coerce.number().int().positive().default(30),

  // Safaricom M-Pesa Daraja (STK Push + Callbacks)
  MPESA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  MPESA_CONSUMER_KEY: z.string().default(''),
  MPESA_CONSUMER_SECRET: z.string().default(''),
  MPESA_SHORTCODE: z
    .string()
    .optional()
    .transform((v) => v?.trim() || '174379'),
  MPESA_TRANSACTION_TYPE: z
    .enum(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline'])
    .default('CustomerPayBillOnline'),
  MPESA_PARTY_B: z
    .string()
    .optional()
    .transform((v) => v?.trim() || ''),
  MPESA_PASSKEY: z.string().default(''),
  MPESA_CALLBACK_URL: z
    .string()
    .optional()
    .transform((v) => v?.trim() || defaultCallbackUrl),
  MPESA_CALLBACK_TOKEN: z.string().default(''),
  DIRECT_URL: z.string().optional(),
  MPESA_SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? process.env.NODE_ENV !== 'production' : v === 'true')),

  // KRA eTIMS OSCU/VSCU Readiness (Phase 4 Adapter)
  KRA_ETIMS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  KRA_ETIMS_TIN: z.string().default('P051880214Q'),
  KRA_ETIMS_BHF_ID: z.string().default('00'),
  KRA_ETIMS_DEVICE_SERIAL: z.string().default('VB-OSCU-PENDING'),
  KRA_ETIMS_API_URL: z.string().default('https://etims-api-sbx.kra.go.ke/etims-api'),
}).superRefine((val, ctx) => {
  if (!isTest && val.NODE_ENV === 'production') {
    if (!val.MPESA_CALLBACK_TOKEN || val.MPESA_CALLBACK_TOKEN.trim().length < 16) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MPESA_CALLBACK_TOKEN'],
        message: 'MPESA_CALLBACK_TOKEN (>= 16 chars) is required in production (fail-closed webhook security).',
      });
    }
  }
});

const rawEnv = isTest
  ? {
      ...process.env,
      NODE_ENV: 'test',
      MPESA_CALLBACK_TOKEN: '',
      MPESA_CONSUMER_KEY: '',
      MPESA_CONSUMER_SECRET: '',
      MPESA_PARTY_B: '',
      MPESA_TRANSACTION_TYPE: 'CustomerPayBillOnline',
      MPESA_PASSKEY: '',
      MPESA_SIMULATOR_ENABLED: 'true',
    }
  : process.env;

const parsed = envSchema.safeParse(rawEnv);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Missing or invalid backend environment variables. Check backend/.env.');
}

export const env = parsed.data;

