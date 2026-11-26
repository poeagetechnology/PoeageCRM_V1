export interface AppConfig {
  nodeEnv: string
  port: number
  projectId: string
  corsOrigins: string[]
  trustProxy: boolean
  checkRevokedTokens: boolean
  usingEmulators: boolean
  publicApiUrl: string
  unsubscribeSecret: string
  rateLimits: { defaultPerMinute: number; intakePerMinute: number; aiPerMinute: number; importPerMinute: number; callbackPerMinute: number }
  ai: { apiKey?: string; model: string; assistantModel: string }
  worker: { pollMs: number; batchSize: number; leaseMs: number }
}

export const APP_CONFIG = Symbol('APP_CONFIG')

function int(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`Invalid configuration: ${name} must be a positive integer`)
  return parsed
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV || 'development'
  const projectId = env.FIREBASE_PROJECT_ID || env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || ''
  if (!projectId) throw new Error('Invalid configuration: FIREBASE_PROJECT_ID is required')

  const usingEmulators = Boolean(env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST)
  if (nodeEnv === 'production' && usingEmulators) {
    // Emulator mode accepts unsigned ID tokens. It must never run in production.
    throw new Error('Invalid configuration: emulator hosts must not be set when NODE_ENV=production')
  }

  const corsOrigins = (env.CORS_ORIGINS || (nodeEnv === 'production' ? '' : 'http://localhost:5173,http://127.0.0.1:5173'))
    .split(',').map((o) => o.trim()).filter(Boolean)
  if (!corsOrigins.length) throw new Error('Invalid configuration: CORS_ORIGINS is required in production')
  for (const origin of corsOrigins) {
    if (origin === '*') throw new Error('Invalid configuration: CORS_ORIGINS must list exact origins, not *')
    const url = new URL(origin)
    if (url.origin !== origin) throw new Error(`Invalid configuration: "${origin}" is not an exact origin`)
  }

  const unsubscribeSecret = env.UNSUBSCRIBE_SECRET || (nodeEnv === 'production' ? '' : 'development-only-unsubscribe-secret')
  if (unsubscribeSecret.length < 24) throw new Error('Invalid configuration: UNSUBSCRIBE_SECRET must be at least 24 characters')

  return {
    nodeEnv,
    port: int(env.PORT, 3001, 'PORT'),
    projectId,
    corsOrigins,
    trustProxy: env.TRUST_PROXY === 'true',
    checkRevokedTokens: env.CHECK_REVOKED_TOKENS !== 'false',
    usingEmulators,
    publicApiUrl: (env.PUBLIC_API_URL || `http://localhost:${env.PORT || 3001}`).replace(/\/$/, ''),
    unsubscribeSecret,
    rateLimits: {
      defaultPerMinute: int(env.RATE_LIMIT_DEFAULT, 300, 'RATE_LIMIT_DEFAULT'),
      intakePerMinute: int(env.RATE_LIMIT_INTAKE, 20, 'RATE_LIMIT_INTAKE'),
      aiPerMinute: int(env.RATE_LIMIT_AI, 10, 'RATE_LIMIT_AI'),
      importPerMinute: int(env.RATE_LIMIT_IMPORT, 10, 'RATE_LIMIT_IMPORT'),
      callbackPerMinute: int(env.RATE_LIMIT_CALLBACK, 300, 'RATE_LIMIT_CALLBACK'),
    },
    ai: {
      apiKey: env.ANTHROPIC_API_KEY || undefined,
      model: env.AI_MODEL || 'claude-opus-5-5',
      assistantModel: env.AI_ASSISTANT_MODEL || 'claude-sonnet-4-6',
    },
    worker: {
      pollMs: int(env.WORKER_POLL_MS, 5000, 'WORKER_POLL_MS'),
      batchSize: int(env.WORKER_BATCH_SIZE, 20, 'WORKER_BATCH_SIZE'),
      leaseMs: int(env.WORKER_LEASE_MS, 60_000, 'WORKER_LEASE_MS'),
    },
  }
}
