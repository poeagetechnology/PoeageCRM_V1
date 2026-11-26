"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_POLICY = exports.widest = exports.PERMISSIONS = exports.ROLES = void 0;
exports.effectivePermissions = effectivePermissions;
exports.teamMembersOf = teamMembersOf;
exports.ROLES = ['super_admin', 'admin', 'project_manager', 'team_lead', 'sales_user', 'developer', 'hr', 'finance'];
exports.PERMISSIONS = [
    'lead.read', 'lead.create', 'lead.edit', 'lead.archive', 'lead.claim', 'lead.assign',
    'lead.transition', 'lead.transition.skip', 'lead.activity', 'lead.followup',
    'lead.duplicate.review', 'lead.merge', 'lead.export', 'lead.import', 'lead.bulk',
    'lead.convert', 'lead.convert.request', 'queue.view',
    'research.run', 'research.review', 'draft.create', 'draft.approve', 'draft.send',
    'sequence.enroll', 'sequence.manage',
    'automation.read', 'automation.edit', 'automation.replay',
    'settings.read', 'settings.edit', 'intake.manage',
    'reports.read', 'reports.coaching', 'audit.read',
];
const RANK = { none: 0, own: 1, team: 2, workspace: 3 };
const widest = (a, b) => (RANK[a] >= RANK[b] ? a : b);
exports.widest = widest;
const scoped = (scope, permissions) => Object.fromEntries(permissions.map((p) => [p, scope]));
const SALES_WORK = [
    'lead.read', 'lead.create', 'lead.edit', 'lead.transition', 'lead.activity', 'lead.followup',
    'research.run', 'research.review', 'draft.create', 'draft.approve', 'draft.send', 'sequence.enroll', 'reports.read',
];
exports.ROLE_POLICY = {
    admin: scoped('workspace', [...exports.PERMISSIONS]),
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
};
/** Read-only access for platform support, only under an approved, unexpired support policy. */
const SUPPORT_PERMISSIONS = ['lead.read', 'reports.read', 'automation.read', 'settings.read'];
function effectivePermissions(uid, role, settings, now) {
    const result = new Map();
    const add = (permission, scope) => result.set(permission, (0, exports.widest)(result.get(permission) ?? 'none', scope));
    for (const [permission, scope] of Object.entries(exports.ROLE_POLICY[role] ?? {}))
        add(permission, scope);
    if (role === 'super_admin') {
        const policy = settings.access.supportPolicy;
        if (policy.approved && policy.expiresAt && new Date(policy.expiresAt) > now) {
            for (const permission of SUPPORT_PERMISSIONS)
                add(permission, 'workspace');
        }
        return result; // grants never widen platform support
    }
    for (const grant of settings.access.grants[uid] ?? [])
        add(grant.permission, grant.scope);
    // The unassigned queue is limited to authorized claimers.
    const claimer = role === 'admin'
        || settings.access.claimerUserIds.includes(uid)
        || (settings.access.claimerRoles.includes(role) && result.has('lead.read'));
    if (claimer) {
        add('queue.view', 'workspace');
        add('lead.claim', 'workspace');
    }
    return result;
}
/** Members who share a team with the actor, plus the actor. */
function teamMembersOf(uid, settings) {
    const ids = new Set([uid]);
    for (const team of settings.access.teams) {
        if (team.leadIds.includes(uid) || team.memberIds.includes(uid)) {
            for (const id of [...team.leadIds, ...team.memberIds])
                ids.add(id);
        }
    }
    return [...ids];
}
//# sourceMappingURL=permissions.js.map