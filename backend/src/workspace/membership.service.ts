import { Injectable } from '@nestjs/common'
import { Clock } from '../common/clock'
import { forbidden } from '../common/errors'
import { safeId, Store } from '../data/store'
import { Actor } from '../policy/actor'
import { ROLES, Role } from '../policy/permissions'
import { SettingsService } from '../settings/settings.service'

export interface Identity {
  uid: string
  email: string
  name: string
}

export interface MemberSummary {
  uid: string
  role: Role
  name: string
  email: string
}

@Injectable()
export class MembershipService {
  constructor(private readonly store: Store, private readonly settings: SettingsService, private readonly clock: Clock) {}

  /**
   * A workspace ID from the browser is only a selection request. Access is granted
   * solely by the server-side membership record for the verified user.
   */
  async resolve(identity: Identity, requestedWorkspaceId?: string): Promise<Actor> {
    let workspaceId = requestedWorkspaceId?.trim()
    if (!workspaceId) {
      const profile = await this.store.user(identity.uid).get()
      workspaceId = profile.get('workspaceId')
    }
    if (!workspaceId || safeId(workspaceId) !== workspaceId) {
      throw forbidden('Your account is not connected to a workspace.')
    }
    const actor = await this.actorFor(workspaceId, identity)
    if (!actor) throw forbidden('You are not a member of this workspace.')
    return actor
  }

  /** Current authority of a user, or null once membership is revoked. Used by the worker too. */
  async actorFor(workspaceId: string, identity: Identity): Promise<Actor | null> {
    const member = await this.store.member(workspaceId, identity.uid).get()
    if (!member.exists || member.get('disabled') === true) return null
    const role = member.get('role') as Role
    if (!ROLES.includes(role)) return null
    const settings = await this.settings.get(workspaceId)
    return Actor.build(identity, workspaceId, role, settings, this.clock.now())
  }

  async role(workspaceId: string, uid: string): Promise<Role | null> {
    const member = await this.store.member(workspaceId, uid).get()
    return member.exists && member.get('disabled') !== true ? (member.get('role') as Role) : null
  }

  async list(workspaceId: string): Promise<MemberSummary[]> {
    const snap = await this.store.workspace(workspaceId).collection('members').limit(500).get()
    const members = snap.docs.filter((d) => d.get('disabled') !== true)
    if (!members.length) return []
    const profiles = await this.store.db.getAll(...members.map((m) => this.store.user(m.id)))
    return members.map((m, i) => {
      // A profile that has moved to another workspace must not leak its details here.
      const profile = profiles[i].get('workspaceId') === workspaceId ? profiles[i].data() : undefined
      return {
        uid: m.id,
        role: m.get('role') as Role,
        name: profile?.displayName || m.id.slice(0, 8),
        email: profile?.email || '',
      }
    })
  }

  /** Members who may own leads: they can work their own records and pass any eligibility list. */
  async eligibleOwners(workspaceId: string): Promise<MemberSummary[]> {
    const [members, settings] = await Promise.all([this.list(workspaceId), this.settings.get(workspaceId)])
    const allowList = settings.assignment.eligibleOwnerIds
    const now = this.clock.now()
    return members.filter((m) => {
      if (m.role === 'super_admin') return false
      if (allowList.length && !allowList.includes(m.uid)) return false
      return Actor.build({ uid: m.uid, email: m.email, name: m.name }, workspaceId, m.role, settings, now).can('lead.activity')
    })
  }
}
