import { forbidden, notFound } from '../common/errors'
import type { EventOrigin, Lead } from '../leads/lead.types'
import type { LeadSettings } from '../settings/settings.types'
import type { Permission, PermissionScope, Role } from './permissions'
import { effectivePermissions, teamMembersOf } from './permissions'

/**
 * The verified caller. Built only from a verified token plus server-side membership
 * records, and required by every service and repository method.
 */
export class Actor {
  constructor(
    readonly uid: string,
    readonly email: string,
    readonly name: string,
    readonly workspaceId: string,
    readonly role: Role,
    private readonly permissions: Map<Permission, PermissionScope>,
    readonly teamMemberIds: string[],
  ) {}

  static build(
    identity: { uid: string; email: string; name: string },
    workspaceId: string,
    role: Role,
    settings: LeadSettings,
    now: Date,
  ) {
    return new Actor(
      identity.uid, identity.email, identity.name, workspaceId, role,
      effectivePermissions(identity.uid, role, settings, now),
      teamMembersOf(identity.uid, settings),
    )
  }

  scope(permission: Permission): PermissionScope {
    return this.permissions.get(permission) ?? 'none'
  }

  can(permission: Permission): boolean {
    return this.scope(permission) !== 'none'
  }

  require(permission: Permission): void {
    if (!this.can(permission)) throw forbidden()
  }

  /** Record-level check. */
  allows(permission: Permission, lead: Pick<Lead, 'workspaceId' | 'assignedTo'>): boolean {
    if (lead.workspaceId !== this.workspaceId) return false
    const scope = this.scope(permission)
    if (scope === 'none') return false
    if (scope === 'workspace') return true
    // Unassigned leads can be read by authorized claimers; changing one requires claiming it first.
    if (!lead.assignedTo) return permission === 'lead.read' && this.can('queue.view')
    if (scope === 'team') return this.teamMemberIds.includes(lead.assignedTo)
    return lead.assignedTo === this.uid
  }

  /** Hides records the caller cannot see (404) and rejects actions they cannot perform (403). */
  authorize(permission: Permission, lead: Pick<Lead, 'workspaceId' | 'assignedTo'>): void {
    if (!this.allows('lead.read', lead)) throw notFound('Lead')
    if (!this.allows(permission, lead)) throw forbidden()
  }

  origin(): EventOrigin {
    return { kind: 'user', actorId: this.uid, depth: 0, ruleChain: [] }
  }

  activityActor() {
    return { type: 'user' as const, id: this.uid, name: this.name }
  }

  describe() {
    return {
      uid: this.uid,
      email: this.email,
      name: this.name,
      workspaceId: this.workspaceId,
      role: this.role,
      permissions: Object.fromEntries(this.permissions),
      teamMemberIds: this.teamMemberIds,
    }
  }
}

export type ActivityActor =
  | { type: 'user'; id: string; name: string }
  | { type: 'system' | 'automation' | 'public' | 'provider'; id: string | null; name: string }

export const SYSTEM_ACTOR: ActivityActor = { type: 'system', id: null, name: 'System' }
