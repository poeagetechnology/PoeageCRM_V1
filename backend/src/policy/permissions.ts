import type { LeadSettings } from '../settings/settings.types'

export const ROLES = ['super_admin', 'admin', 'project_manager', 'team_lead', 'sales_user', 'developer', 'hr', 'finance'] as const
export type Role = (typeof ROLES)[number]

export const PERMISSIONS = [
  'lead.read', 'lead.create', 'lead.edit', 'lead.archive', 'lead.claim', 'lead.assign',
  'lead.transition', 'lead.transition.skip', 'lead.activity', 'lead.followup',
  'lead.duplicate.review', 'lead.merge', 'lead.export', 'lead.import', 'lead.bulk',
  'lead.convert', 'lead.convert.request', 'queue.view',
  'research.run', 'research.review', 'draft.create', 'draft.approve', 'draft.send',
  'sequence.enroll', 'sequence.manage',
  'automation.read', 'automation.edit', 'automation.replay',
  'settings.read', 'settings.edit', 'intake.manage',
  'reports.read', 'reports.coaching', 'audit.read',
] as const
export type Permission = (typeof PERMISSIONS)[number]

export type PermissionScope = 'none' | 'own' | 'team' | 'workspace'
const RANK: Record<PermissionScope, number> = { none: 0, own: 1, team: 2, workspace: 3 }
export const widest = (a: PermissionScope, b: PermissionScope): PermissionScope => (RANK[a] >= RANK[b] ? a : b)

type RolePolicy = Partial<Record<Permission, PermissionScope>>

const scoped = (scope: PermissionScope, permissions: Permission[]): RolePolicy =>
  Object.fromEntries(permissions.map((p) => [p, scope]))

const SALES_WORK: Permission[] = [
  'lead.read', 'lead.create', 'lead.edit', 'lead.transition', 'lead.activity', 'lead.followup',
  'research.run', 'research.review', 'draft.create', 'draft.approve', 'draft.send', 'sequence.enroll', 'reports.read',
]

export const ROLE_POLICY: Record<Role, RolePolicy> = {
  admin: scoped('workspace', [...PERMISSIONS]),
  // Manage permitted leads; conversion only through an explicit grant.
  project_manager: scoped('team', [
    ...SALES_WORK, 'lead.archive', 'lead.transition.skip', 'lead.duplicate.review', 'lead.convert.request', 'lead.bulk',
  ]),
  // Team visibility, assignment and coaching reports.
  team_lead: scoped('team', [
    ...SALES_WORK, 'lead.archive', 'lead.assign', 'lead.transition.skip', 'lead.duplicate.review',
    'lead.convert.request', 'lead.bulk', 'reports.coaching',
  ]),
  // Own leads, activity, follow-ups and conversion requests.
  sales_user: scoped('own', [...SALES_WORK, 'lead.convert.request']),
  developer: {},
  hr: {},
  finance: {},
  super_admin: {},
}

/** Read-only access for platform support, only under an approved, unexpired support policy. */
const SUPPORT_PERMISSIONS: Permission[] = ['lead.read', 'reports.read', 'automation.read', 'settings.read']

export function effectivePermissions(
  uid: string,
  role: Role,
  settings: LeadSettings,
  now: Date,
): Map<Permission, PermissionScope> {
  const result = new Map<Permission, PermissionScope>()
  const add = (permission: Permission, scope: PermissionScope) =>
    result.set(permission, widest(result.get(permission) ?? 'none', scope))

  for (const [permission, scope] of Object.entries(ROLE_POLICY[role] ?? {})) add(permission as Permission, scope!)

  if (role === 'super_admin') {
    const policy = settings.access.supportPolicy
    if (policy.approved && policy.expiresAt && new Date(policy.expiresAt) > now) {
      for (const permission of SUPPORT_PERMISSIONS) add(permission, 'workspace')
    }
    return result // grants never widen platform support
  }

  for (const grant of settings.access.grants[uid] ?? []) add(grant.permission, grant.scope)

  // The unassigned queue is limited to authorized claimers.
  const claimer = role === 'admin'
    || settings.access.claimerUserIds.includes(uid)
    || (settings.access.claimerRoles.includes(role) && result.has('lead.read'))
  if (claimer) {
    add('queue.view', 'workspace')
    add('lead.claim', 'workspace')
  }
  return result
}

/** Members who share a team with the actor, plus the actor. */
export function teamMembersOf(uid: string, settings: LeadSettings): string[] {
  const ids = new Set<string>([uid])
  for (const team of settings.access.teams) {
    if (team.leadIds.includes(uid) || team.memberIds.includes(uid)) {
      for (const id of [...team.leadIds, ...team.memberIds]) ids.add(id)
    }
  }
  return [...ids]
}
