export interface ServiceAccount {
  project_id: string
  client_email: string
  private_key: string
}

/** Accepts the key file's JSON, or the same JSON base64-encoded. */
export function parseServiceAccount(value: string | undefined): ServiceAccount | undefined {
  const raw = value?.trim()
  if (!raw) return undefined
  try {
    return JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'))
  } catch {
    // The parser's own message could quote part of the key.
    throw new Error('Invalid configuration: FIREBASE_SERVICE_ACCOUNT is not valid JSON')
  }
}
