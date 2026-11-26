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
exports.AssignmentService = void 0;
const common_1 = require("@nestjs/common");
const serialize_1 = require("../common/serialize");
const store_1 = require("../data/store");
let AssignmentService = class AssignmentService {
    store;
    constructor(store) {
        this.store = store;
    }
    /**
     * Chooses an owner inside the caller's transaction. Round-robin and capacity
     * routing read and write one routing document, so concurrent intake serializes
     * on it and cannot exceed an owner's limit.
     */
    async route(tx, workspaceId, settings, eligibleOwnerIds, now) {
        const none = (reason) => ({ ownerId: null, reason, commit: () => undefined });
        const { strategy, defaultOwnerId, capacityPerOwner } = settings.assignment;
        const eligible = [...eligibleOwnerIds].sort();
        if (strategy === 'manual')
            return none('manual_assignment');
        if (strategy === 'default_owner') {
            return defaultOwnerId && eligible.includes(defaultOwnerId)
                ? { ownerId: defaultOwnerId, reason: 'default_owner', commit: () => undefined }
                : none('default_owner_not_eligible');
        }
        if (!settings.features.advancedAssignment)
            return none('advanced_assignment_disabled');
        if (!eligible.length)
            return none('no_eligible_owner');
        const ref = this.store.doc(workspaceId, 'leadCounters', 'routing');
        const state = await tx.get(ref);
        const lastOwner = state.get('lastOwnerId') ?? '';
        // Rotation starts after the last chosen owner, so membership changes do not skew it.
        const rotation = [...eligible.filter((id) => id > lastOwner), ...eligible.filter((id) => id <= lastOwner)];
        let ownerId = rotation[0];
        if (strategy === 'capacity') {
            const loads = [];
            for (const id of rotation) {
                const count = await tx.get(this.store.col(workspaceId, 'leads')
                    .where('assignedTo', '==', id).where('archived', '==', false).where('isOpen', '==', true).count());
                loads.push({ id, load: count.data().count });
            }
            const available = loads.filter((l) => l.load < capacityPerOwner);
            if (!available.length)
                return none('all_owners_at_capacity');
            const lowest = Math.min(...available.map((l) => l.load));
            ownerId = available.find((l) => l.load === lowest).id;
        }
        const chosen = ownerId;
        return {
            ownerId: chosen,
            reason: strategy,
            commit: () => tx.set(ref, { lastOwnerId: chosen, updatedAt: (0, serialize_1.ts)(now) }, { merge: true }),
        };
    }
};
exports.AssignmentService = AssignmentService;
exports.AssignmentService = AssignmentService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store])
], AssignmentService);
//# sourceMappingURL=assignment.service.js.map