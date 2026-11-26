import { Transaction } from 'firebase-admin/firestore'
import { stableId } from '../common/hash'
import { ts } from '../common/serialize'
import type { Store } from '../data/store'
import type { Writer } from '../jobs/enqueue'

export const NOTIFICATION_KINDS = [
  'assignment', 'follow_up_due', 'follow_up_overdue', 'stage_change', 'automation_failure', 'automation',
  'sla_breach', 'duplicate', 'conversion_requested', 'conversion_decided', 'research_ready', 'delivery_problem',
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export interface NotificationInput {
  kind: NotificationKind
  title: string
  body: string
  leadId?: string | null
}

/**
 * In-app notification. The ID derives from the recipient and the causing event, so
 * replaying that event cannot notify twice.
 */
export function writeNotification(
  writer: Writer,
  store: Store,
  workspaceId: string,
  userId: string,
  input: NotificationInput,
  dedupeKey: string,
  now: Date,
) {
  const id = stableId(userId, dedupeKey)
  // merge: a replay must not mark an already-read notification as unread.
  ;(writer as Transaction).set(store.doc(workspaceId, 'leadNotifications', id), {
    workspaceId, userId,
    kind: input.kind,
    title: input.title.slice(0, 150),
    body: input.body.slice(0, 500),
    leadId: input.leadId ?? null,
    dedupeKey,
    createdAt: ts(now),
  }, { merge: true })
}
