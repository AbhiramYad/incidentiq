const path = require('path');
const { z } = require('zod');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const bool = (fallback) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((v) => v === 'true');

const blankToUndefined = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

/**
 * Environment variables are validated once at startup so the app fails fast
 * with a readable message instead of crashing later on a missing value.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('1d'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),

  // Bcrypt password hashing rounds (10–14, default 12; 4 in test).
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

  // Shared secret monitoring tools must send in the X-Webhook-Secret header.
  WEBHOOK_SECRET: z.string().min(16, 'WEBHOOK_SECRET must be at least 16 characters'),

  // AI (OpenRouter). With no key the app falls back to rule-based triage.
  OPENROUTER_API_KEY: z.preprocess(blankToUndefined, z.string().optional()),
  AI_MODEL: z.string().default('google/gemma-4-31b-it:free'),
  AI_FALLBACK_MODELS: z.string().default('z-ai/glm-5.3:free,openrouter/free'),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),

  // Incident behaviour
  AUTO_TRIAGE: bool(true),
  AI_TRIAGE_DELAY_MS: z.coerce.number().int().min(0).default(8000),
  REOPEN_WINDOW_MINUTES: z.coerce.number().int().min(0).default(30),

  // Demo simulator
  ENABLE_SIMULATOR: bool(true),
  SIMULATOR_SPREAD_MS: z.coerce.number().int().min(0).default(12000),
});

function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return Object.freeze(parsed.data);
}

module.exports = loadEnv();
module.exports.loadEnv = loadEnv;
