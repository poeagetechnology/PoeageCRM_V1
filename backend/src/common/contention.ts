import { describeError, log } from './logger'

const GRPC_INVALID_ARGUMENT = 3
const GRPC_ABORTED = 10
// A competing transaction can also surface as INVALID_ARGUMENT. The emulator says
// "Transaction is invalid or closed"; production reports an expired transaction.
// Matching the wording keeps genuine invalid-argument bugs from being retried.
const CLOSED_TRANSACTION = /transaction (is invalid or closed|has expired|is no longer valid)/i

/** True when Firestore gave up on a transaction because of competing work. */
export function isContention(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return code === GRPC_ABORTED || (code === GRPC_INVALID_ARGUMENT && CLOSED_TRANSACTION.test(String(message)))
}

/**
 * Runs the work again after contention has outlasted the SDK's own retries. Only
 * for work that is safe to repeat.
 */
export async function retryOnContention<T>(work: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work()
    } catch (error) {
      if (!isContention(error) || attempt >= attempts) throw error
      log('warn', 'transaction_retry', { attempt, error: describeError(error) })
      // Jitter keeps competing requests from colliding again at the same moment.
      await new Promise((resolve) => setTimeout(resolve, attempt * 150 + Math.random() * 250))
    }
  }
}
