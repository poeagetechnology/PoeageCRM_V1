// Entry point when the API runs as one serverless function (Vercel). The HTTP API
// and a bounded pass over due background jobs share the function, so no separate
// worker process is needed.
import 'reflect-metadata'
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { NestFactory } from '@nestjs/core'
import { createApp } from './bootstrap'
import { describeError, log } from './common/logger'
import { AppConfig, loadConfig } from './config/config'
import { parseServiceAccount } from './firebase/service-account'
import { JobRunner } from './jobs/job-runner'
import { MaintenanceService } from './jobs/maintenance.service'
import { WorkerModule } from './worker.module'

type WaitUntil = (work: Promise<unknown>) => void

const IDLE_PASS_MS = 60_000
const PASS_BUDGET_MS = 40_000

let config: AppConfig | undefined
let api: Promise<(req: IncomingMessage, res: ServerResponse) => void> | undefined
let jobs: Promise<{ runner: JobRunner; maintenance: MaintenanceService }> | undefined
let queue: Promise<unknown> = Promise.resolve()
let lastPass = 0

/** Fills in what the platform already knows, so only the service account has to be set. */
function environment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const account = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT)
  const site = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined
  return {
    ...env,
    NODE_ENV: env.NODE_ENV || 'production',
    TRUST_PROXY: env.TRUST_PROXY || 'true',
    FIREBASE_PROJECT_ID: env.FIREBASE_PROJECT_ID || account?.project_id,
    CORS_ORIGINS: env.CORS_ORIGINS || site,
    PUBLIC_API_URL: env.PUBLIC_API_URL || site,
    // Stable for as long as the key is. Set UNSUBSCRIBE_SECRET to survive a key rotation.
    UNSUBSCRIBE_SECRET: env.UNSUBSCRIBE_SECRET
      || (account && createHash('sha256').update(`unsubscribe:${account.private_key}`).digest('hex')),
  }
}

const settings = () => (config ??= loadConfig(environment(process.env)))

async function startApi() {
  const app = await createApp(settings())
  await app.init()
  return app.getHttpAdapter().getInstance()
}

async function startJobs() {
  const context = await NestFactory.createApplicationContext(WorkerModule.register(settings()), {
    logger: ['error', 'warn'], abortOnError: false,
  })
  return { runner: context.get(JobRunner), maintenance: context.get(MaintenanceService) }
}

/** Runs due jobs until none are left or the time budget is spent. Passes never overlap. */
export function runDueJobs(periodic = false): Promise<number> {
  lastPass = Date.now()
  const pass = queue.then(async () => {
    const started = Date.now()
    const { runner, maintenance } = await (jobs ??= startJobs())
    if (periodic) await maintenance.schedulePeriodicWork()
    let total = 0
    let processed: number
    do {
      processed = await runner.tick()
      total += processed
    } while (processed && Date.now() - started < PASS_BUDGET_MS)
    return total
  })
  queue = pass.catch((error) => {
    jobs = undefined
    log('error', 'job_pass_failed', { error: describeError(error) })
  })
  return pass
}

function reply(res: ServerResponse, status: number, body: object) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

export async function handle(req: IncomingMessage, res: ServerResponse, waitUntil: WaitUntil) {
  try {
    if (process.env.VERCEL && !process.env.FIREBASE_SERVICE_ACCOUNT) {
      return reply(res, 503, { error: {
        code: 'NOT_CONFIGURED',
        message: 'The server key is missing. Add FIREBASE_SERVICE_ACCOUNT in Vercel, then redeploy.',
      } })
    }
    if (req.url?.startsWith('/api/cron')) {
      const secret = process.env.CRON_SECRET
      if (secret && req.headers.authorization !== `Bearer ${secret}`) return reply(res, 401, { error: { code: 'UNAUTHENTICATED' } })
      return reply(res, 200, { processed: await runDueJobs(true) })
    }
    const app = await (api ??= startApi())
    // A write may have queued work; otherwise check for due reminders about once a minute.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET') || Date.now() - lastPass > IDLE_PASS_MS) {
      const answered = new Promise((resolve) => res.once('close', resolve))
      waitUntil(answered.then(() => runDueJobs()).catch(() => undefined))
    }
    app(req, res)
  } catch (error) {
    api = undefined
    log('error', 'serverless_failed', { error: describeError(error) })
    if (!res.headersSent) reply(res, 500, { error: { code: 'INTERNAL', message: 'The server could not start.' } })
  }
}
