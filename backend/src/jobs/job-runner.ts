import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DocumentReference } from 'firebase-admin/firestore'
import { Clock } from '../common/clock'
import { describeError, log } from '../common/logger'
import { ts } from '../common/serialize'
import { APP_CONFIG, AppConfig } from '../config/config'
import { Store } from '../data/store'
import { JobHandlers } from './job-handlers'
import type { Job } from './job.types'

export const backoffMs = (attempt: number) => Math.min(3_600_000, 30_000 * 2 ** Math.max(0, attempt - 1))

/** Leases bounded batches of due jobs. An expired lease is reclaimed after a crash or restart. */
@Injectable()
export class JobRunner {
  readonly id = `worker-${randomUUID()}`
  private stopping = false

  constructor(
    private readonly store: Store,
    private readonly handlers: JobHandlers,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async claim(ref: DocumentReference): Promise<Job | null> {
    return this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const job = snap.data() as Job | undefined
      if (!job) return null
      const now = this.clock.now()
      const due = job.state === 'pending' && job.dueAt.toMillis() <= now.getTime()
      const expired = job.state === 'leased' && job.leaseExpiresAt !== null && job.leaseExpiresAt.toMillis() <= now.getTime()
      if (!due && !expired) return null
      const claimed: Job = {
        ...job, state: 'leased', leaseOwner: this.id,
        leaseExpiresAt: ts(new Date(now.getTime() + this.config.worker.leaseMs)),
        attempts: job.attempts + 1, updatedAt: ts(now),
      }
      tx.set(ref, claimed)
      return claimed
    })
  }

  /** Writes the outcome only while this worker still holds the lease. */
  private async settle(ref: DocumentReference, update: Partial<Job>) {
    await this.store.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (snap.get('leaseOwner') !== this.id || snap.get('state') !== 'leased') return
      tx.update(ref, { leaseOwner: null, leaseExpiresAt: null, updatedAt: ts(this.clock.now()), ...update })
    })
  }

  private async execute(ref: DocumentReference, job: Job) {
    const finish = (state: 'done' | 'dead', lastError: string | null) =>
      this.settle(ref, { state, lastError, finishedAt: ts(this.clock.now()) })

    if (job.attempts > job.maxAttempts) {
      await finish('dead', job.lastError ?? 'Lease expired too many times')
      await this.handlers.onDead(job, job.lastError ?? 'Lease expired too many times')
      return
    }
    const heartbeat = setInterval(() => {
      this.settle(ref, {
        leaseOwner: this.id, leaseExpiresAt: ts(new Date(this.clock.now().getTime() + this.config.worker.leaseMs)),
      }).catch((error) => log('warn', 'lease_heartbeat_failed', { error: describeError(error) }))
    }, Math.max(5000, this.config.worker.leaseMs / 3))
    try {
      const result = await this.handlers.run(job)
      if (result?.again) {
        await this.settle(ref, { state: 'pending', payload: result.again, attempts: 0, dueAt: ts(this.clock.now()), lastError: null })
      } else {
        await finish('done', null)
      }
    } catch (error) {
      const message = describeError(error)
      log('error', 'job_failed', { jobId: ref.id, kind: job.kind, attempt: job.attempts, error: message })
      if (job.attempts >= job.maxAttempts) {
        await finish('dead', message)
        await this.handlers.onDead(job, message)
      } else {
        await this.settle(ref, { state: 'pending', lastError: message, dueAt: ts(new Date(this.clock.now().getTime() + backoffMs(job.attempts))) })
      }
    } finally {
      clearInterval(heartbeat)
    }
  }

  /** One pass over due and abandoned jobs. Returns how many were processed. */
  async tick(): Promise<number> {
    const now = ts(this.clock.now())
    const jobs = this.store.db.collectionGroup('leadJobs')
    const [expired, due] = await Promise.all([
      jobs.where('state', '==', 'leased').where('leaseExpiresAt', '<=', now).orderBy('leaseExpiresAt', 'asc').limit(this.config.worker.batchSize).get(),
      jobs.where('state', '==', 'pending').where('dueAt', '<=', now).orderBy('dueAt', 'asc').limit(this.config.worker.batchSize).get(),
    ])
    let processed = 0
    for (const doc of [...expired.docs, ...due.docs].slice(0, this.config.worker.batchSize)) {
      if (this.stopping) break
      // Only queues that sit directly under a workspace are trusted.
      if (doc.ref.parent.parent?.parent.id !== 'workspaces' || doc.get('workspaceId') !== doc.ref.parent.parent.id) continue
      try {
        const job = await this.claim(doc.ref)
        if (!job) continue
        await this.execute(doc.ref, job)
        processed++
      } catch (error) {
        log('error', 'job_processing_error', { jobId: doc.id, error: describeError(error) })
      }
    }
    return processed
  }

  async run(onPeriodic: () => Promise<void>) {
    let lastPeriodic = 0
    while (!this.stopping) {
      let processed = 0
      try {
        processed = await this.tick()
        if (Date.now() - lastPeriodic > 600_000) {
          lastPeriodic = Date.now()
          await onPeriodic()
        }
      } catch (error) {
        log('error', 'worker_tick_failed', { error: describeError(error) })
      }
      if (!processed && !this.stopping) await new Promise((resolve) => setTimeout(resolve, this.config.worker.pollMs))
    }
  }

  stop() {
    this.stopping = true
  }
}
