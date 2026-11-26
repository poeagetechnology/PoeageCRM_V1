"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_ACTOR = exports.Actor = void 0;
const errors_1 = require("../common/errors");
const permissions_1 = require("./permissions");
/**
 * The verified caller. Built only from a verified token plus server-side membership
 * records, and required by every service and repository method.
 */
class Actor {
    uid;
    email;
    name;
    workspaceId;
    role;
    permissions;
    teamMemberIds;
    constructor(uid, email, name, workspaceId, role, permissions, teamMemberIds) {
        this.uid = uid;
        this.email = email;
        this.name = name;
        this.workspaceId = workspaceId;
        this.role = role;
        this.permissions = permissions;
        this.teamMemberIds = teamMemberIds;
    }
    static build(identity, workspaceId, role, settings, now) {
        return new Actor(identity.uid, identity.email, identity.name, workspaceId, role, (0, permissions_1.effectivePermissions)(identity.uid, role, settings, now), (0, permissions_1.teamMembersOf)(identity.uid, settings));
    }
    scope(permission) {
        return this.permissions.get(permission) ?? 'none';
    }
    can(permission) {
        return this.scope(permission) !== 'none';
    }
    require(permission) {
        if (!this.can(permission))
            throw (0, errors_1.forbidden)();
    }
    /** Record-level check. */
    allows(permission, lead) {
        if (lead.workspaceId !== this.workspaceId)
            return false;
        const scope = this.scope(permission);
        if (scope === 'none')
            return false;
        if (scope === 'workspace')
            return true;
        // Unassigned leads can be read by authorized claimers; changing one requires claiming it first.
        if (!lead.assignedTo)
            return permission === 'lead.read' && this.can('queue.view');
        if (scope === 'team')
            return this.teamMemberIds.includes(lead.assignedTo);
        return lead.assignedTo === this.uid;
    }
    /** Hides records the caller cannot see (404) and rejects actions they cannot perform (403). */
    authorize(permission, lead) {
        if (!this.allows('lead.read', lead))
            throw (0, errors_1.notFound)('Lead');
        if (!this.allows(permission, lead))
            throw (0, errors_1.forbidden)();
    }
    origin() {
        return { kind: 'user', actorId: this.uid, depth: 0, ruleChain: [] };
    }
    activityActor() {
        return { type: 'user', id: this.uid, name: this.name };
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
        };
    }
}
exports.Actor = Actor;
exports.SYSTEM_ACTOR = { type: 'system', id: null, name: 'System' };
//# sourceMappingURL=actor.js.map