import { Injectable } from '@nestjs/common'
import { Clock } from '../common/clock'
import { Page, pageQueries } from '../common/pagination'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import type { Writer } from '../jobs/enqueue'
import type { Actor, ActivityActor } from '../policy/actor'

export interface AuditEntry {
  action: string
  leadId?: string | null
  details?: Record<string, unknown>
}

@Injectable()
export class AuditService {
  constructor(private readonly store: Store, private readonly clock: Clock) {}

  /** Writes inside the caller's transaction or batch so the trail commits with the change. */
  record(writer: Writer, workspaceId: string, actor: ActivityActor, entry: AuditEntry) {
    const ref = this.store.col(workspaceId, 'leadAudit').doc()
    ;(writer as FirebaseFirestore.Transaction).set(ref, {
      workspaceId,
      action: entry.action,
      leadId: entry.leadId ?? null,
      actor,
      details: entry.details ?? {},
      at: ts(this.clock.now()),
    })
  }

  async recordNow(workspaceId: string, actor: ActivityActor, entry: AuditEntry) {
    const batch = this.store.db.batch()
    this.record(batch, workspaceId, actor, entry)
    await batch.commit()
  }

  async list(actor: Actor, query: { cursor?: string; pageSize: number; leadId?: string }): Promise<Page<unknown>> {
    actor.require('audit.read')
    let q: FirebaseFirestore.Query = this.store.col(actor.workspaceId, 'leadAudit')
    if (query.leadId) q = q.where('leadId', '==', query.leadId)
    const page = await pageQueries([q], { field: 'at', direction: 'desc' }, query.cursor, query.pageSize)
    return { ...page, items: page.items.map((d) => ({ id: d.id, ...serialize<object>(d.data()) })) }
  }
}
