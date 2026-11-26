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
exports.AuditService = void 0;
const common_1 = require("@nestjs/common");
const clock_1 = require("../common/clock");
const pagination_1 = require("../common/pagination");
const serialize_1 = require("../common/serialize");
const store_1 = require("../data/store");
let AuditService = class AuditService {
    store;
    clock;
    constructor(store, clock) {
        this.store = store;
        this.clock = clock;
    }
    /** Writes inside the caller's transaction or batch so the trail commits with the change. */
    record(writer, workspaceId, actor, entry) {
        const ref = this.store.col(workspaceId, 'leadAudit').doc();
        writer.set(ref, {
            workspaceId,
            action: entry.action,
            leadId: entry.leadId ?? null,
            actor,
            details: entry.details ?? {},
            at: (0, serialize_1.ts)(this.clock.now()),
        });
    }
    async recordNow(workspaceId, actor, entry) {
        const batch = this.store.db.batch();
        this.record(batch, workspaceId, actor, entry);
        await batch.commit();
    }
    async list(actor, query) {
        actor.require('audit.read');
        let q = this.store.col(actor.workspaceId, 'leadAudit');
        if (query.leadId)
            q = q.where('leadId', '==', query.leadId);
        const page = await (0, pagination_1.pageQueries)([q], { field: 'at', direction: 'desc' }, query.cursor, query.pageSize);
        return { ...page, items: page.items.map((d) => ({ id: d.id, ...(0, serialize_1.serialize)(d.data()) })) };
    }
};
exports.AuditService = AuditService;
exports.AuditService = AuditService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store, clock_1.Clock])
], AuditService);
//# sourceMappingURL=audit.service.js.map