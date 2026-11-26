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
exports.EngagementService = void 0;
const common_1 = require("@nestjs/common");
const calendar_1 = require("../common/calendar");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const pagination_1 = require("../common/pagination");
const serialize_1 = require("../common/serialize");
const store_1 = require("../data/store");
const enqueue_1 = require("../jobs/enqueue");
const settings_service_1 = require("../settings/settings.service");
const lead_domain_1 = require("./lead-domain");
const lead_types_1 = require("./lead.types");
const leads_service_1 = require("./leads.service");
let EngagementService = class EngagementService {
    store;
    settings;
    leads;
    clock;
    constructor(store, settings, leads, clock) {
        this.store = store;
        this.settings = settings;
        this.leads = leads;
        this.clock = clock;
    }
    async context(workspaceId) {
        return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() };
    }
    // ─── Activities ─────────────────────────────────────────
    async logActivity(actor, leadId, dto) {
        const direction = dto.type === 'reply' ? 'inbound' : dto.type === 'note' ? undefined : dto.direction ?? 'outbound';
        if (dto.type === 'call' && !dto.outcome)
            throw (0, errors_1.invalid)('Record the outcome of the call.', { outcome: 'Required for calls.' });
        const lead = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const current = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.activity');
            (0, lead_domain_1.assertNotArchived)(current);
            const at = dto.occurredAt ? (0, serialize_1.parseDate)(dto.occurredAt, 'occurredAt', errors_1.invalid) : ctx.now;
            if (at.getTime() > ctx.now.getTime() + 300_000)
                throw (0, errors_1.invalid)('An activity cannot be in the future.', { occurredAt: 'In the future.' });
            const changes = {
                ...(0, lead_domain_1.contactEffects)(current, { type: dto.type, direction, outcome: dto.outcome }, at),
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
            };
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), dto.type, dto.summary, {
                direction: direction ?? null, outcome: dto.outcome ?? null, details: dto.details ?? null,
                durationMinutes: dto.durationMinutes ?? null,
            }, at);
            if (direction === 'inbound') {
                (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                    type: 'lead.customer_replied', leadId, origin: actor.origin(), after: { channel: dto.type },
                }, ctx.now);
            }
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, actor.workspaceId, leadId, ctx.now);
            return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, current, changes, actor.origin());
        });
        return this.leads.view(lead, actor, await this.settings.get(actor.workspaceId));
    }
    async listActivities(actor, leadId, query) {
        await this.leads.load(actor, leadId);
        const q = this.store.col(actor.workspaceId, 'leadActivities').where('leadId', '==', leadId);
        const page = await (0, pagination_1.pageQueries)([q], { field: 'at', direction: 'desc' }, query.cursor, query.pageSize ?? pagination_1.DEFAULT_PAGE_SIZE);
        return { ...page, items: page.items.map((d) => ({ id: d.id, ...(0, serialize_1.serialize)(d.data()) })) };
    }
    // ─── Follow-ups ─────────────────────────────────────────
    async createFollowUp(actor, leadId, dto) {
        const dueAt = (0, serialize_1.parseDate)(dto.dueAt, 'dueAt', errors_1.invalid);
        if (dueAt.getTime() < this.clock.now().getTime() - 60_000)
            throw (0, errors_1.invalid)('Choose a due time in the future.', { dueAt: 'In the past.' });
        if (dto.ownerId)
            await this.leads.assertEligibleOwner(actor.workspaceId, dto.ownerId);
        return this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.followup');
            (0, lead_domain_1.assertNotArchived)(lead);
            if (lead.status === 'lost')
                throw new errors_1.ApiError('CONFLICT', 'Reopen this lost lead before scheduling a follow-up.');
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, leadId);
            const followUp = (0, lead_domain_1.createFollowUp)(tx, ctx, actor.workspaceId, leadId, {
                type: dto.type, title: dto.title, notes: dto.notes, dueAt, ownerId: dto.ownerId ?? lead.assignedTo ?? actor.uid,
            }, actor.activityActor(), actor.origin());
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, actor.workspaceId, leadId, ctx.now);
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                ...(0, lead_domain_1.nextFollowUp)([...pending, followUp]), noFollowUpReason: null, lastActivityAt: (0, serialize_1.ts)(ctx.now),
            }, actor.origin());
            return (0, serialize_1.serialize)(followUp);
        });
    }
    async updateFollowUp(actor, followUpId, dto) {
        const ref = this.store.doc(actor.workspaceId, 'leadFollowUps', followUpId);
        return this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const snap = await tx.get(ref);
            const data = snap.data();
            if (!data)
                throw (0, errors_1.notFound)('Follow-up');
            let lead;
            try {
                lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, data.leadId);
                actor.authorize('lead.followup', lead);
            }
            catch (error) {
                // Do not reveal that a follow-up exists on a lead the caller cannot see.
                if (error instanceof errors_1.ApiError && error.code === 'NOT_FOUND')
                    throw (0, errors_1.notFound)('Follow-up');
                throw error;
            }
            (0, lead_domain_1.assertWritable)(lead);
            (0, lead_domain_1.assertNotArchived)(lead);
            const followUp = { id: snap.id, ...data };
            if (followUp.status !== 'pending') {
                if (dto.action === 'complete' && followUp.status === 'completed' && followUp.outcome === dto.outcome)
                    return (0, serialize_1.serialize)(followUp);
                throw new errors_1.ApiError('CONFLICT', `This follow-up is already ${followUp.status}.`);
            }
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, lead.id);
            const others = pending.filter((f) => f.id !== followUp.id);
            let updated;
            let remaining = others;
            if (dto.action === 'reschedule') {
                const dueAt = (0, serialize_1.parseDate)(dto.dueAt, 'dueAt', errors_1.invalid);
                if (dueAt.getTime() < ctx.now.getTime() - 60_000)
                    throw (0, errors_1.invalid)('Choose a due time in the future.', { dueAt: 'In the past.' });
                // The new version makes reminders queued for the old time obsolete.
                updated = { ...followUp, dueAt: (0, serialize_1.ts)(dueAt), scheduleVersion: followUp.scheduleVersion + 1, origin: actor.origin(), updatedAt: (0, serialize_1.ts)(ctx.now) };
                remaining = [...others, updated];
                (0, lead_domain_1.scheduleFollowUpJobs)(tx, ctx, actor.workspaceId, updated);
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_rescheduled', `Follow-up rescheduled: ${followUp.title}`, { followUpId, from: followUp.dueAt.toDate().toISOString(), to: dueAt.toISOString(), reason: dto.reason ?? null });
            }
            else if (dto.action === 'complete') {
                updated = {
                    ...followUp, status: 'completed', outcome: dto.outcome, completedAt: (0, serialize_1.ts)(ctx.now), completedBy: actor.uid, updatedAt: (0, serialize_1.ts)(ctx.now),
                };
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_completed', `Follow-up completed: ${followUp.title}`, { followUpId, outcome: dto.outcome });
            }
            else {
                updated = { ...followUp, status: 'cancelled', outcome: dto.reason ?? 'Cancelled', updatedAt: (0, serialize_1.ts)(ctx.now) };
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'follow_up_cancelled', `Follow-up cancelled: ${followUp.title}`, { followUpId, reason: dto.reason ?? null });
            }
            const { id: _id, ...stored } = updated;
            tx.set(ref, stored);
            if ((0, lead_types_1.isOpenStage)(lead.status))
                (0, lead_domain_1.scheduleInactivity)(tx, ctx, actor.workspaceId, lead.id, ctx.now);
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, { ...(0, lead_domain_1.nextFollowUp)(remaining), lastActivityAt: (0, serialize_1.ts)(ctx.now) }, actor.origin());
            return (0, serialize_1.serialize)(updated);
        });
    }
    async followUpsForLead(actor, leadId) {
        await this.leads.load(actor, leadId);
        const snap = await this.store.col(actor.workspaceId, 'leadFollowUps')
            .where('leadId', '==', leadId).orderBy('dueAt', 'asc').limit(200).get();
        return { items: snap.docs.map((d) => (0, serialize_1.serialize)({ id: d.id, ...d.data() })) };
    }
    /** Workspace list, filtered by the access each follow-up's lead grants. */
    async listFollowUps(actor, query) {
        actor.require('lead.read');
        const settings = await this.settings.get(actor.workspaceId);
        const pageSize = query.pageSize ?? pagination_1.DEFAULT_PAGE_SIZE;
        const now = this.clock.now();
        let base = this.store.col(actor.workspaceId, 'leadFollowUps')
            .where('status', '==', query.status ?? 'pending');
        const owner = query.owner === 'me' ? actor.uid : query.owner;
        if (owner)
            base = base.where('ownerId', '==', owner);
        let from = query.from ? (0, serialize_1.parseDate)(query.from, 'from', errors_1.invalid) : null;
        let to = query.to ? (0, serialize_1.parseDate)(query.to, 'to', errors_1.invalid) : null;
        if (query.due) {
            const { start, end } = (0, calendar_1.dayBounds)(now, settings.calendar.timezone);
            if (query.due === 'overdue')
                to = now;
            if (query.due === 'today')
                [from, to] = [start, end];
            if (query.due === 'week')
                [from, to] = [start, new Date(start.getTime() + 7 * 86_400_000)];
        }
        if (from)
            base = base.where('dueAt', '>=', (0, serialize_1.ts)(from));
        if (to)
            base = base.where('dueAt', '<', (0, serialize_1.ts)(to));
        const sort = { field: 'dueAt', direction: 'asc' };
        const visible = [];
        let cursor = query.cursor;
        let exhausted = false;
        // Bounded scan: filtering happens before the page is cut, so pages stay full.
        for (let round = 0; round < 20 && visible.length <= pageSize && !exhausted; round++) {
            const snap = await (0, pagination_1.applyCursor)(base, sort, cursor).limit(100).get();
            if (snap.empty) {
                exhausted = true;
                break;
            }
            const leadIds = [...new Set(snap.docs.map((d) => d.get('leadId')))];
            const leadSnaps = await this.store.db.getAll(...leadIds.map((id) => this.store.doc(actor.workspaceId, 'leads', id)));
            const byId = new Map(leadSnaps.filter((s) => s.exists).map((s) => [s.id, { id: s.id, ...s.data() }]));
            for (const doc of snap.docs) {
                const lead = byId.get(doc.get('leadId'));
                if (lead && !lead.archived && actor.allows('lead.read', lead))
                    visible.push({ doc, lead });
            }
            cursor = (0, pagination_1.encodeCursor)(sort, snap.docs[snap.docs.length - 1]);
            exhausted = snap.size < 100;
        }
        const page = visible.slice(0, pageSize);
        return {
            items: page.map(({ doc, lead }) => (0, serialize_1.serialize)({
                id: doc.id, ...doc.data(),
                lead: { id: lead.id, name: lead.name, company: lead.company, status: lead.status },
            })),
            // If the scan limit was reached first, the client continues from the scan position.
            nextCursor: visible.length > pageSize
                ? (0, pagination_1.encodeCursor)(sort, page[page.length - 1].doc)
                : exhausted ? null : cursor ?? null,
            pageSize,
        };
    }
};
exports.EngagementService = EngagementService;
exports.EngagementService = EngagementService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store,
        settings_service_1.SettingsService,
        leads_service_1.LeadsService,
        clock_1.Clock])
], EngagementService);
//# sourceMappingURL=engagement.service.js.map