"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MembershipService = void 0;
const common_1 = require("@nestjs/common");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const store_1 = require("../data/store");
const actor_1 = require("../policy/actor");
const permissions_1 = require("../policy/permissions");
const settings_service_1 = require("../settings/settings.service");
let MembershipService = class MembershipService {
    store;
    settings;
    clock;
    constructor(store, settings, clock) {
        this.store = store;
        this.settings = settings;
        this.clock = clock;
    }
    /**
     * A workspace ID from the browser is only a selection request. Access is granted
     * solely by the server-side membership record for the verified user.
     */
    async resolve(identity, requestedWorkspaceId) {
        let workspaceId = requestedWorkspaceId?.trim();
        if (!workspaceId) {
            const profile = await this.store.user(identity.uid).get();
            workspaceId = profile.get('workspaceId');
        }
        if (!workspaceId || (0, store_1.safeId)(workspaceId) !== workspaceId) {
            throw (0, errors_1.forbidden)('Your account is not connected to a workspace.');
        }
        const actor = await this.actorFor(workspaceId, identity);
        if (!actor)
            throw (0, errors_1.forbidden)('You are not a member of this workspace.');
        return actor;
    }
    /** Current authority of a user, or null once membership is revoked. Used by the worker too. */
    async actorFor(workspaceId, identity) {
        const member = await this.store.member(workspaceId, identity.uid).get();
        if (!member.exists || member.get('disabled') === true)
            return null;
        const role = member.get('role');
        if (!permissions_1.ROLES.includes(role))
            return null;
        const settings = await this.settings.get(workspaceId);
        return actor_1.Actor.build(identity, workspaceId, role, settings, this.clock.now());
    }
    async role(workspaceId, uid) {
        const member = await this.store.member(workspaceId, uid).get();
        return member.exists && member.get('disabled') !== true ? member.get('role') : null;
    }
    async list(workspaceId) {
        const snap = await this.store.workspace(workspaceId).collection('members').limit(500).get();
        const members = snap.docs.filter((d) => d.get('disabled') !== true);
        if (!members.length)
            return [];
        const profiles = await this.store.db.getAll(...members.map((m) => this.store.user(m.id)));
        return members.map((m, i) => {
            // A profile that has moved to another workspace must not leak its details here.
            const profile = profiles[i].get('workspaceId') === workspaceId ? profiles[i].data() : undefined;
            return {
                uid: m.id,
                role: m.get('role'),
                name: profile?.displayName || m.id.slice(0, 8),
                email: profile?.email || '',
            };
        });
    }
    /** Members who may own leads: they can work their own records and pass any eligibility list. */
    async eligibleOwners(workspaceId) {
        const [members, settings] = await Promise.all([this.list(workspaceId), this.settings.get(workspaceId)]);
        const allowList = settings.assignment.eligibleOwnerIds;
        const now = this.clock.now();
        return members.filter((m) => {
            if (m.role === 'super_admin')
                return false;
            if (allowList.length && !allowList.includes(m.uid))
                return false;
            return actor_1.Actor.build({ uid: m.uid, email: m.email, name: m.name }, workspaceId, m.role, settings, now).can('lead.activity');
        });
    }
};
exports.MembershipService = MembershipService;
exports.MembershipService = MembershipService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store, settings_service_1.SettingsService, clock_1.Clock])
], MembershipService);
//# sourceMappingURL=membership.service.js.map