// Starts the real API, worker and web app against the local Firebase emulators.
import assert from 'node:assert/strict'
import { ChildProcess, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const PROJECT = 'demo-poeagecrm'
// The web app connects to these fixed addresses in emulator mode.
export const AUTH_HOST = '127.0.0.1:9099'
export const FIRESTORE_HOST = '127.0.0.1:8080'
const API_PORT = 3101
const WEB_PORT = 5199
export const APP = `http://localhost:${WEB_PORT}`
export const API = `http://localhost:${API_PORT}/api/v1`

// Compiled to backend/dist-test/test/e2e/support.
export const BACKEND = path.resolve(__dirname, '../../../..')
const ROOT = path.resolve(BACKEND, '..')

/** Refuses to go further unless this process can only reach the demo project on this machine. */
export function assertEmulatorsOnly() {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, FIRESTORE_HOST, 'Run through "npm run test:e2e".')
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, AUTH_HOST, 'Run through "npm run test:e2e".')
  assert.equal(process.env.GCLOUD_PROJECT, PROJECT, 'The emulators must run the demo project.')
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS
}

/**
 * A new environment holding only what the operating system needs. Credentials,
 * API keys and home folders (where cloud logins are stored) are not passed on.
 */
function childEnv(scratch: string, extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: Record<string, string> = {}
  for (const name of ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name]) env[name] = process.env[name]!
  }
  for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'CLOUDSDK_CONFIG']) env[name] = scratch
  return { ...env, ...extra } as NodeJS.ProcessEnv
}

interface Service {
  name: string
  process: ChildProcess
  output: () => string
}

function start(name: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Service {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  const collect = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-200_000) }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  return { name, process: child, output: () => output }
}

async function line(service: Service, marker: string): Promise<string> {
  for (let i = 0; i < 360; i++) {
    const found = service.output().split('\n').find((l) => l.includes(marker))
    if (found) return found
    if (service.process.exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`${service.name} did not report "${marker}":\n${service.output().slice(-3000)}`)
}

async function assertFree(url: string) {
  const answered = await fetch(url, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)
  assert.equal(answered, false, `${url} is already in use. Stop that server: the test must start its own.`)
}

export interface Stack {
  /** What the API and worker reported about their own targets. */
  targets: Record<string, { projectId: string; emulators: boolean }>
  logs(): string
  stop(): void
}

export async function startStack(): Promise<Stack> {
  assertEmulatorsOnly()
  await assertFree(`${API}/health`)
  await assertFree(APP)
  const scratch = mkdtempSync(path.join(tmpdir(), 'poeage-e2e-'))
  const server = childEnv(scratch, {
    NODE_ENV: 'development', FIREBASE_PROJECT_ID: PROJECT, GCLOUD_PROJECT: PROJECT,
    FIRESTORE_EMULATOR_HOST: FIRESTORE_HOST, FIREBASE_AUTH_EMULATOR_HOST: AUTH_HOST,
    PORT: String(API_PORT), PUBLIC_API_URL: `http://localhost:${API_PORT}`, CORS_ORIGINS: APP, WORKER_POLL_MS: '500',
  })
  const services: Service[] = []
  const stop = () => {
    for (const s of services) s.process.kill()
    try {
      rmSync(scratch, { recursive: true, force: true })
    } catch { /* a file may still be locked while a process exits */ }
  }
  try {
    const api = start('api', ['dist/main.js'], BACKEND, server)
    const worker = start('worker', ['dist/worker.js'], BACKEND, server)
    const web = start('web', ['backend/scripts/e2e-vite.mjs', String(WEB_PORT), scratch], ROOT,
      childEnv(scratch, { VITE_USE_EMULATORS: 'true', VITE_API_BASE_URL: API }))
    services.push(api, worker, web)

    const targets: Stack['targets'] = {}
    for (const [service, marker] of [[api, 'api_listening'], [worker, 'worker_started']] as const) {
      const { projectId, emulators } = JSON.parse(await line(service, marker))
      assert.deepEqual({ projectId, emulators }, { projectId: PROJECT, emulators: true }, `${service.name} targets the wrong services`)
      targets[service.name] = { projectId, emulators }
    }
    await line(web, 'vite_ready')
    return { targets, stop, logs: () => services.map((s) => `--- ${s.name} ---\n${s.output().slice(-4000)}`).join('\n') }
  } catch (error) {
    stop()
    throw error
  }
}
