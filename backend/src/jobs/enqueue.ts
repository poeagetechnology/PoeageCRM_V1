import { randomUUID } from 'node:crypto'
import { DocumentReference, Transaction, WriteBatch } from 'firebase-admin/firestore'
import { ts } from '../common/serialize'
import type { Store } from '../data/store'
import type { EventOrigin } from '../leads/lead.types'
import { DomainEvent, EventType, Job, JobKind, MAX_ATTEMPTS } from './job.types'

export type Writer = Transaction | WriteBatch

const set = (writer: Writer, ref: DocumentReference, data: object) => (writer as Transaction).set(ref, data)

export function newJob(workspaceId: string, kind: JobKind, payload: Record<string, unknown>, dueAt: Date, now: Date): Job {
  return {
    workspaceId, kind, payload,
    state: 'pending',
    dueAt: ts(dueAt),
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    leaseOwner: null,
    leaseExpiresAt: null,
    lastError: null,
    createdAt: ts(now),
    updatedAt: ts(now),
    finishedAt: null,
  }
}

/** Writes a job in the caller's transaction or batch. A fixed ID replaces any earlier schedule. */
export function enqueueJob(
  writer: Writer,
  store: Store,
  workspaceId: string,
  kind: JobKind,
  payload: Record<string, unknown>,
  options: { now: Date; dueAt?: Date; id?: string },
): string {
  const id = options.id ?? randomUUID()
  set(writer, store.doc(workspaceId, 'leadJobs', id), newJob(workspaceId, kind, payload, options.dueAt ?? options.now, options.now))
  return id
}

export interface EventInput {
  id?: string
  type: EventType
  leadId: string
  origin: EventOrigin
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}

/** Transactional outbox: the event commits atomically with the change that caused it. */
export function emitEvent(writer: Writer, store: Store, workspaceId: string, input: EventInput, now: Date): DomainEvent {
  const event: DomainEvent = {
    id: input.id ?? randomUUID(),
    type: input.type,
    version: 1,
    workspaceId,
    leadId: input.leadId,
    occurredAt: now.toISOString(),
    origin: input.origin,
    before: input.before ?? null,
    after: input.after ?? null,
  }
  enqueueJob(writer, store, workspaceId, 'event', { event }, { now, id: `event-${event.id}` })
  return event
}
