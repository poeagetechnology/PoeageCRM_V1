// Typed client for the lead automation API. The workspace header is only a
// selection request; the server decides access from its own membership records.
import { auth } from '@/lib/firebase'
import { useAuthStore } from '@/hooks/useAuthStore'

// On the deployed site the API is on the same address. A localhost or placeholder
// value only makes sense when the app itself is opened on this computer.
const onThisPc = ['localhost', '127.0.0.1'].includes(window.location.hostname)
const configured: string | undefined = import.meta.env.VITE_API_BASE_URL
const usable = configured && (onThisPc || !/localhost|127\.0\.0\.1|YOUR-BACKEND-URL/.test(configured))
export const API_BASE = (usable ? configured : onThisPc ? 'http://localhost:3001/api/v1' : '/api/v1').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: any,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  get fields(): Record<string, string> {
    return this.details?.fields ?? {}
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

interface Options {
  body?: unknown
  query?: Query
  idempotencyKey?: string
  /** Public endpoints send no credentials. */
  anonymous?: boolean
}

export const newIdempotencyKey = () => crypto.randomUUID()

function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const suffix = params.toString()
  return `${API_BASE}${path}${suffix ? `?${suffix}` : ''}`
}

async function send(method: string, path: string, options: Options, forceRefresh: boolean): Promise<Response> {
  const headers: Record<string, string> = {}
  if (!options.anonymous) {
    const user = auth.currentUser
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    headers.Authorization = `Bearer ${await user.getIdToken(forceRefresh)}`
    const workspaceId = useAuthStore.getState().user?.workspaceId
    if (workspaceId) headers['X-Workspace-Id'] = workspaceId
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
  try {
    return await fetch(buildUrl(path, options.query), {
      method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError(0, navigator.onLine ? 'API_UNREACHABLE' : 'OFFLINE',
      navigator.onLine ? 'The lead service cannot be reached. Check that the API is running.' : 'You are offline.')
  }
}

async function request(method: string, path: string, options: Options = {}): Promise<Response> {
  let response = await send(method, path, options, false)
  // An expired token is refreshed once before giving up.
  if (response.status === 401 && !options.anonymous) response = await send(method, path, options, true)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.error?.code ?? 'INTERNAL_ERROR', body?.error?.message ?? 'The request failed.', body?.error?.details)
  }
  return response
}

async function json<T>(method: string, path: string, options?: Options): Promise<T> {
  return (await request(method, path, options)).json() as Promise<T>
}

export const api = {
  get: <T = any>(path: string, query?: Query) => json<T>('GET', path, { query }),
  post: <T = any>(path: string, body?: unknown, options: Omit<Options, 'body'> = {}) => json<T>('POST', path, { ...options, body: body ?? {} }),
  patch: <T = any>(path: string, body: unknown) => json<T>('PATCH', path, { body }),
  put: <T = any>(path: string, body: unknown) => json<T>('PUT', path, { body }),
  delete: <T = any>(path: string) => json<T>('DELETE', path),
  publicGet: <T = any>(path: string) => json<T>('GET', path, { anonymous: true }),
  publicPost: <T = any>(path: string, body: unknown) => json<T>('POST', path, { anonymous: true, body }),
  async download(path: string, fileName: string, query?: Query) {
    const blob = await (await request('GET', path, { query })).blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    URL.revokeObjectURL(url)
  },
}
