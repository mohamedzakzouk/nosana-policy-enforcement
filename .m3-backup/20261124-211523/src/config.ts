import 'dotenv/config';
import { z } from 'zod';

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().min(1),
  ADMIN_API_KEY: z.string().min(32),
  ENFORCEMENT_MODE: z.enum(['dry_run', 'live']).default('dry_run'),
  LIVE_ENFORCEMENT_ACK: z.string().optional(),
  NOSANA_JOB_STOP_AUTHORITY_CONFIRMED: z.enum(['true', 'false']).default('false'),
  CREDENTIAL_ENCRYPTION_KEY: z.string().optional(),
  NOSANA_CLIENT_FACTORY_MODULE: z.string().optional(),
  M2_WORKER_POLL_MS: z.coerce.number().int().min(250).max(60_000).default(1_000),
  M2_LEASE_SECONDS: z.coerce.number().int().min(10).max(600).default(60),
  M2_CONFIRM_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(30_000),
  M2_CONFIRM_POLL_MS: z.coerce.number().int().min(250).max(10_000).default(2_000),
  M2_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  M2_RETRY_BASE_MS: z.coerce.number().int().min(500).max(60_000).default(2_000),
  M2_RETRY_MAX_MS: z.coerce.number().int().min(1_000).max(600_000).default(60_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')
}).superRefine((value, ctx) => {
  if (value.M2_LEASE_SECONDS * 1000 <= value.M2_CONFIRM_TIMEOUT_MS + value.M2_CONFIRM_POLL_MS) {
    ctx.addIssue({ code: 'custom', path: ['M2_LEASE_SECONDS'], message: 'Lease must exceed job-state confirmation timeout plus one polling interval' });
  }
});

const parsed = ConfigSchema.safeParse(process.env);
if (!parsed.success) throw new Error(`Invalid environment configuration:\n${parsed.error.message}`);

if (parsed.data.ENFORCEMENT_MODE === 'live') {
  if (parsed.data.LIVE_ENFORCEMENT_ACK !== 'I_UNDERSTAND_JOB_STOP_IS_TERMINAL') {
    throw new Error('Live enforcement requires LIVE_ENFORCEMENT_ACK=I_UNDERSTAND_JOB_STOP_IS_TERMINAL');
  }
  if (parsed.data.NOSANA_JOB_STOP_AUTHORITY_CONFIRMED !== 'true') {
    throw new Error('Live enforcement is blocked until V-01 job-stop authority is confirmed for the operator account');
  }
  if (!parsed.data.CREDENTIAL_ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(parsed.data.CREDENTIAL_ENCRYPTION_KEY)) {
    throw new Error('Live enforcement requires CREDENTIAL_ENCRYPTION_KEY (32-byte hex value)');
  }
  if (!parsed.data.NOSANA_CLIENT_FACTORY_MODULE) {
    throw new Error('Live enforcement requires NOSANA_CLIENT_FACTORY_MODULE');
  }
}

export const config = {
  nodeEnv: parsed.data.NODE_ENV,
  port: parsed.data.PORT,
  host: parsed.data.HOST,
  databaseUrl: parsed.data.DATABASE_URL,
  adminApiKey: parsed.data.ADMIN_API_KEY,
  enforcementMode: parsed.data.ENFORCEMENT_MODE,
  credentialEncryptionKey: parsed.data.CREDENTIAL_ENCRYPTION_KEY,
  nosanaClientFactoryModule: parsed.data.NOSANA_CLIENT_FACTORY_MODULE,
  worker: {
    pollMs: parsed.data.M2_WORKER_POLL_MS,
    leaseSeconds: parsed.data.M2_LEASE_SECONDS,
    confirmTimeoutMs: parsed.data.M2_CONFIRM_TIMEOUT_MS,
    confirmPollMs: parsed.data.M2_CONFIRM_POLL_MS,
    maxAttempts: parsed.data.M2_MAX_ATTEMPTS,
    retryBaseMs: parsed.data.M2_RETRY_BASE_MS,
    retryMaxMs: parsed.data.M2_RETRY_MAX_MS
  },
  logLevel: parsed.data.LOG_LEVEL
} as const;
