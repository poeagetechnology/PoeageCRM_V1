import { Injectable } from '@nestjs/common'
import { localDay } from '../common/calendar'
import { Clock } from '../common/clock'
import { log } from '../common/logger'
import { ts } from '../common/serialize'
import { Store } from '../data/store'
import { scoreChanges } from '../leads/lead-domain'
import { isOpenStage, Lead } from '../leads/lead.types'
import { SettingsService } from '../settings/settings.service'
import { emitEvent, enqueueJob } from './enqueue'

const DAY = 86_400_000
const DELETE_BATCH = 300

/** Rescoring after a weight change, daily digests and the retention sweep. */
@Injectable()
export class MaintenanceService {
  constructor(private readonly store: Store, private readonly settings: SettingsService, private readonly clock: Clock) {}

  /** Recomputes every lead with the current weights. Resumable through the cursor. */
  async rescore(workspaceId: string, afterId: string | null): Promise<string | null> {
    let query: FirebaseFirestore.Query = this.store.col(workspaceId, 'leads').orderBy('__name__').limit(100)
    if (afterId) query = query.startAfter(afterId)
    const snap = await query.get()
    for (const doc of snap.docs) {
      await this.store.db.runTransaction(async (tx) => {
        const settings = await this.settings.getInTx(tx, workspaceId)
        const current = (await tx.get(doc.ref)).data() as Lead | undefined
        if (!current || current.mergedIntoId || current.scoreVersion === `v${settings.scoring.version}`) return
        const scored = scoreChanges(current.score, current, settings)
        tx.update(doc.ref, scored.changes as unknown as FirebaseFirestore.DocumentData)
        if (scored.crossed && !current.archived && isOpenStage(current.status)) {
          emitEvent(tx, this.store, workspaceId, {
            type: 'lead.score_threshold_crossed', leadId: doc.id,
            origin: { kind: 'system', actorId: null, depth: 0, ruleChain: [] },
            before: { score: current.score }, after: { score: scored.changes.score },
          }, this.clock.now())
        }
      })
    }
    return snap.size === 100 ? snap.docs[snap.docs.length - 1].id : null
  }

  async schedulePeriodicWork() {
    const now = this.clock.now()
    const digestUsers = await this.store.db.collectionGroup('leadUserPrefs').where('emailDigest', '==', true).limit(1000).get()
    for (const doc of digestUsers.docs) {
      const workspaceId = doc.ref.parent.parent!.id
      const settings = await this.settings.get(workspaceId)
      if (!settings.notifications.emailDigestEnabled) continue
      const id = `digest-${doc.id}-${localDay(now, settings.calendar.timezone)}`
      const ref = this.store.doc(workspaceId, 'leadJobs', id)
      if ((await ref.get()).exists) continue
      const batch = this.store.db.batch()
      enqueueJob(batch, this.store, workspaceId, 'digest', { userId: doc.id }, { now, id })
      await batch.commit()
    }
    const retaining = await this.store.db.collectionGroup('leadSettings').where('retention.enabled', '==', true).limit(500).get()
    for (const doc of retaining.docs) await this.applyRetention(doc.ref.parent.parent!.id)
  }

  /**
   * Deletes only after retention is switched on AND the policy is signed off.
   * Suppression records, activities and the audit trail are never removed here.
   */
  async applyRetention(workspaceId: string): Promise<Record<string, number>> {
    const settings = await this.settings.get(workspaceId)
    if (!settings.retention.enabled || !settings.policyApprovals.retention) return {}
    const now = this.clock.now()
    const marker = this.store.doc(workspaceId, 'leadCounters', `retention-${localDay(now, settings.calendar.timezone)}`)
    if ((await marker.get()).exists) return {}
    const cutoff = (days: number) => ts(new Date(now.getTime() - days * DAY))
    const removed: Record<string, number> = {}
    const purge = async (label: string, query: FirebaseFirestore.Query) => {
      const snap = await query.limit(DELETE_BATCH).get()
      if (snap.empty) return
      const batch = this.store.db.batch()
      for (const doc of snap.docs) batch.delete(doc.ref)
      await batch.commit()
      removed[label] = (removed[label] ?? 0) + snap.size
    }
    await purge('research', this.store.col(workspaceId, 'leadResearch').where('createdAt', '<', cutoff(settings.retention.researchDays)))
    await purge('deliveries', this.store.col(workspaceId, 'leadDeliveries').where('createdAt', '<', cutoff(settings.retention.deliveryDays)))
    await purge('jobs', this.store.col(workspaceId, 'leadJobs').where('finishedAt', '<', cutoff(settings.retention.jobDays)))
    await purge('idempotency', this.store.col(workspaceId, 'leadIdempotency').where('expiresAt', '<', ts(now)))
    const imports = await this.store.col(workspaceId, 'leadImports').where('createdAt', '<', cutoff(settings.retention.importRowDays)).limit(20).get()
    for (const doc of imports.docs) await purge('importRows', doc.ref.collection('rows'))
    await marker.set({ workspaceId, removed, at: ts(now) })
    log('info', 'retention_applied', { workspaceId, removed })
    return removed
  }
}
