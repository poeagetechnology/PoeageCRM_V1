import { Injectable } from '@nestjs/common'
import { Store } from '../data/store'
import type { Actor } from '../policy/actor'
import { Clock } from './clock'
import { ApiError, invalid } from './errors'
import { canonicalJson, sha256, stableId } from './hash'
import { ts } from './serialize'

const IN_PROGRESS_TIMEOUT_MS = 60_000
export const IDEMPOTENCY_TTL_MS = 7 * 86_400_000

/**
 * Idempotency-Key support for retryable writes. The same key and payload return
 * the first response; the same key with a different payload is rejected.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly store: Store, private readonly clock: Clock) {}

  async run<T>(actor: Actor, operation: string, key: string | undefined, payload: unknown, work: () => Promise<T>): Promise<T> {
    if (!key) return work()
    if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(key)) throw invalid('Idempotency-Key must be 8-128 letters, digits or _ . : - characters.')
    const ref = this.store.doc(actor.workspaceId, 'leadIdempotency', stableId(actor.uid, operation, key))
    const requestHash = sha256(canonicalJson(payload ?? null))

    const replay = await this.store.db.runTransaction(async (tx) => {
      const now = this.clock.now()
      const snap = await tx.get(ref)
      if (snap.exists) {
        if (snap.get('requestHash') !== requestHash) {
          throw new ApiError('IDEMPOTENCY_CONFLICT', 'This Idempotency-Key was already used with a different request.')
        }
        if (snap.get('state') === 'done') return { response: snap.get('response') as string }
        if (now.getTime() - snap.get('startedAt').toMillis() < IN_PROGRESS_TIMEOUT_MS) {
          throw new ApiError('REQUEST_IN_PROGRESS', 'The original request is still being processed. Retry shortly.')
        }
      }
      tx.set(ref, {
        workspaceId: actor.workspaceId, operation, requestHash, state: 'in_progress',
        startedAt: ts(now), expiresAt: ts(new Date(now.getTime() + IDEMPOTENCY_TTL_MS)),
      })
      return null
    })
    if (replay) return JSON.parse(replay.response) as T

    let result: T
    try {
      result = await work()
    } catch (error) {
      // A failed attempt releases the key so the caller can correct and retry.
      await ref.delete().catch(() => undefined)
      throw error
    }
    await ref.update({ state: 'done', response: JSON.stringify(result ?? null) })
    return result
  }
}
