// Runs the real API against the Firebase Auth and Firestore emulators.
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { Auth } from 'firebase-admin/auth'
import { Timestamp } from 'firebase-admin/firestore'
import { createApp } from '../../src/bootstrap'
import { Clock } from '../../src/common/clock'
import { AppConfig, loadConfig } from '../../src/config/config'
import { Store } from '../../src/data/store'
import { FIREBASE_AUTH } from '../../src/firebase/firebase'
import type { Role } from '../../src/policy/permissions'

process.env.LOG_LEVEL ||= 'silent'

export class TestClock extends Clock {
  private offset = 0

  override now(): Date {
    return new Date(Date.now() + this.offset)
  }

  advance(ms: number) {
    this.offset += ms
  }

  setTo(date: Date) {
    this.offset = date.getTime() - Date.now()
  }

  reset() {
    this.offset = 0
  }
}

export interface TestUser {
  uid: string
  email: string
  token: string
  role: Role
  name: string
}

export interface ApiResponse<T = any> {
  status: number
  body: T
  headers: Headers
  text: string
}

export interface Harness {
  app: NestExpressApplication
  config: AppConfig
  clock: TestClock
  store: Store
  auth: Auth
  url: string
  api<T = any>(user: TestUser | null, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<ApiResponse<T>>
  createUser(role: Role, workspaceId: string, name?: string): Promise<TestUser>
  createWorkspace(label: string): Promise<{ id: string; admin: TestUser }>
  signIn(email: string): Promise<string>
  close(): Promise<void>
}

const PASSWORD = 'emulator-only-password'

export async function startHarness(env: Record<string, string> = {}): Promise<Harness> {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Integration tests must run inside the Firebase emulators (npm run test:emulator).')
  }
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    FIREBASE_PROJECT_ID: 'demo-poeagecrm',
    RATE_LIMIT_DEFAULT: '100000',
    RATE_LIMIT_INTAKE: '100000',
    RATE_LIMIT_AI: '100000',
    RATE_LIMIT_IMPORT: '100000',
    RATE_LIMIT_CALLBACK: '100000',
    ...env,
  })
  const clock = new TestClock()
  const app = await createApp(config, clock)
  await app.listen(0, '127.0.0.1')
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`
  const store = app.get(Store)
  const auth = app.get<Auth>(FIREBASE_AUTH)

  async function signIn(email: string) {
    const response = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }) },
    )
    const body = await response.json() as { idToken?: string }
    if (!body.idToken) throw new Error(`Sign-in failed for ${email}`)
    return body.idToken
  }

  async function createUser(role: Role, workspaceId: string, name: string = role): Promise<TestUser> {
    const email = `${name}-${randomUUID().slice(0, 8)}@example.test`.toLowerCase()
    const record = await auth.createUser({ email, password: PASSWORD, displayName: name, emailVerified: true })
    await store.member(workspaceId, record.uid).set({ userId: record.uid, role, joinedAt: Timestamp.now() })
    await store.user(record.uid).set({ uid: record.uid, email, displayName: name, workspaceId, role, createdAt: Timestamp.now() })
    return { uid: record.uid, email, role, name, token: await signIn(email) }
  }

  return {
    app, config, clock, store, auth, url, signIn, createUser,
    async createWorkspace(label) {
      const id = `ws-${label}-${randomUUID().slice(0, 8)}`
      await store.workspace(id).set({ name: label, ownerId: id, planId: 'starter', subscriptionStatus: 'active', createdAt: Timestamp.now() })
      return { id, admin: await createUser('admin', id, `admin-${label}`) }
    },
    async api(user, method, path, body, headers = {}) {
      const response = await fetch(`${url}${path}`, {
        method,
        headers: {
          ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      })
      const text = await response.text()
      let parsed: any = text
      try {
        parsed = text ? JSON.parse(text) : null
      } catch { /* non-JSON response */ }
      return { status: response.status, body: parsed, headers: response.headers, text }
    },
    close: () => app.close(),
  }
}

export const inHours = (clock: Clock, hours: number) => new Date(clock.now().getTime() + hours * 3_600_000).toISOString()

export const leadInput = (overrides: Record<string, unknown> = {}) => {
  const suffix = randomUUID().slice(0, 8)
  return {
    name: `Contact ${suffix}`,
    company: `Company ${suffix}`,
    email: `contact-${suffix}@example.test`,
    phone: `+9198${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    industry: 'Manufacturing',
    ...overrides,
  }
}
