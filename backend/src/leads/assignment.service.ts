import { Injectable } from '@nestjs/common'
import { Transaction } from 'firebase-admin/firestore'
import { ts } from '../common/serialize'
import { Store } from '../data/store'
import type { LeadSettings } from '../settings/settings.types'

export interface RoutingDecision {
  ownerId: string | null
  reason: string
  /** Must run after all transaction reads. */
  commit: () => void
}

@Injectable()
export class AssignmentService {
  constructor(private readonly store: Store) {}

  /**
   * Chooses an owner inside the caller's transaction. Round-robin and capacity
   * routing read and write one routing document, so concurrent intake serializes
   * on it and cannot exceed an owner's limit.
   */
  async route(
    tx: Transaction,
    workspaceId: string,
    settings: LeadSettings,
    eligibleOwnerIds: string[],
    now: Date,
  ): Promise<RoutingDecision> {
    const none = (reason: string): RoutingDecision => ({ ownerId: null, reason, commit: () => undefined })
    const { strategy, defaultOwnerId, capacityPerOwner } = settings.assignment
    const eligible = [...eligibleOwnerIds].sort()

    if (strategy === 'manual') return none('manual_assignment')
    if (strategy === 'default_owner') {
      return defaultOwnerId && eligible.includes(defaultOwnerId)
        ? { ownerId: defaultOwnerId, reason: 'default_owner', commit: () => undefined }
        : none('default_owner_not_eligible')
    }
    if (!settings.features.advancedAssignment) return none('advanced_assignment_disabled')
    if (!eligible.length) return none('no_eligible_owner')

    const ref = this.store.doc(workspaceId, 'leadCounters', 'routing')
    const state = await tx.get(ref)
    const lastOwner = (state.get('lastOwnerId') as string | undefined) ?? ''
    // Rotation starts after the last chosen owner, so membership changes do not skew it.
    const rotation = [...eligible.filter((id) => id > lastOwner), ...eligible.filter((id) => id <= lastOwner)]

    let ownerId: string | null = rotation[0]
    if (strategy === 'capacity') {
      const loads: { id: string; load: number }[] = []
      for (const id of rotation) {
        const count = await tx.get(this.store.col(workspaceId, 'leads')
          .where('assignedTo', '==', id).where('archived', '==', false).where('isOpen', '==', true).count())
        loads.push({ id, load: count.data().count })
      }
      const available = loads.filter((l) => l.load < capacityPerOwner)
      if (!available.length) return none('all_owners_at_capacity')
      const lowest = Math.min(...available.map((l) => l.load))
      ownerId = available.find((l) => l.load === lowest)!.id
    }

    const chosen = ownerId
    return {
      ownerId: chosen,
      reason: strategy,
      commit: () => tx.set(ref, { lastOwnerId: chosen, updatedAt: ts(now) }, { merge: true }),
    }
  }
}
