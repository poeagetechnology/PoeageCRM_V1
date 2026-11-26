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
exports.DuplicatesService = exports.MERGE_CHOICE_FIELDS = void 0;
exports.mergeConsent = mergeConsent;
const common_1 = require("@nestjs/common");
const firestore_1 = require("firebase-admin/firestore");
const audit_service_1 = require("../audit/audit.service");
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
exports.MERGE_CHOICE_FIELDS = [
    'name', 'company', 'contactRole', 'email', 'phone', 'website', 'industry', 'region', 'serviceInterest',
    'estimatedValue', 'currency', 'preferredChannel', 'notes', 'priority', 'sourceDetail',
];
const CHILD_COLLECTIONS = [
    'leadActivities', 'leadFollowUps', 'leadResearch', 'leadDrafts', 'leadDeliveries', 'leadTouches', 'leadEnrollments',
];
const MERGE_BATCH = 200;
const earliest = (a, b) => (!a ? b : !b ? a : a.toMillis() <= b.toMillis() ? a : b);
const latest = (a, b) => (!a ? b : !b ? a : a.toMillis() >= b.toMillis() ? a : b);
/**
 * Opt-outs from either record always survive. A permission grant only transfers
 * when the merged record keeps the address or number it was given for.
 */
function mergeConsent(survivor, loser, mergedKeys) {
    const result = {};
    const keyFor = (lead, channel) => channel === 'email' ? lead.emailKey : lead.phoneKey;
    for (const channel of lead_types_1.CHANNELS) {
        const a = survivor.consent[channel];
        const b = loser.consent[channel];
        const optOut = [a, b].find((c) => c.status === 'opted_out');
        if (optOut) {
            result[channel] = optOut;
            continue;
        }
        const target = keyFor(mergedKeys, channel);
        const grant = [[survivor, a], [loser, b]].find(([lead, c]) => c.status === 'granted' && keyFor(lead, channel) === target);
        result[channel] = grant ? grant[1] : { status: 'unknown', source: null, updatedAt: null };
    }
    return result;
}
let DuplicatesService = class DuplicatesService {
    store;
    settings;
    leads;
    audit;
    clock;
    constructor(store, settings, leads, audit, clock) {
        this.store = store;
        this.settings = settings;
        this.leads = leads;
        this.audit = audit;
        this.clock = clock;
    }
    async describe(actor, docs) {
        const ids = [...new Set(docs.flatMap((d) => d.get('leadIds')))];
        if (!ids.length)
            return [];
        const snaps = await this.store.db.getAll(...ids.map((id) => this.store.doc(actor.workspaceId, 'leads', id)));
        const byId = new Map(snaps.filter((s) => s.exists).map((s) => [s.id, { id: s.id, ...s.data() }]));
        return docs.flatMap((doc) => {
            const pair = doc.get('leadIds').map((id) => byId.get(id));
            // Reviewing needs access to both records; otherwise the pair is not shown.
            if (pair.some((lead) => !lead || !actor.allows('lead.duplicate.review', lead)))
                return [];
            return [(0, serialize_1.serialize)({
                    id: doc.id,
                    matchedOn: doc.get('matchedOn'),
                    kind: doc.get('kind'),
                    signals: doc.get('signals') ?? null,
                    similarity: doc.get('similarity') ?? null,
                    status: doc.get('status'),
                    detectedAt: doc.get('detectedAt'),
                    decidedAt: doc.get('decidedAt'),
                    reason: doc.get('reason'),
                    leads: pair.map((lead) => ({
                        id: lead.id, revision: lead.revision, name: lead.name, company: lead.company, email: lead.email, phone: lead.phone,
                        contactRole: lead.contactRole, website: lead.website, industry: lead.industry, region: lead.region,
                        serviceInterest: lead.serviceInterest, estimatedValue: lead.estimatedValue, currency: lead.currency,
                        preferredChannel: lead.preferredChannel, notes: lead.notes, priority: lead.priority, sourceDetail: lead.sourceDetail,
                        status: lead.status, source: lead.source, assignedTo: lead.assignedTo, createdAt: lead.createdAt,
                        convertedClientId: lead.convertedClientId,
                    })),
                })];
        });
    }
    async list(actor, status, cursor, pageSize = pagination_1.DEFAULT_PAGE_SIZE) {
        actor.require('lead.duplicate.review');
        const query = this.store.col(actor.workspaceId, 'leadDuplicates').where('status', '==', status);
        const page = await (0, pagination_1.pageQueries)([query], { field: 'detectedAt', direction: 'desc' }, cursor, pageSize);
        return { ...page, items: await this.describe(actor, page.items) };
    }
    async forLead(actor, leadId) {
        await this.leads.load(actor, leadId);
        if (!actor.can('lead.duplicate.review'))
            return { items: [] };
        const snap = await this.store.col(actor.workspaceId, 'leadDuplicates').where('leadIds', 'array-contains', leadId).limit(50).get();
        return { items: await this.describe(actor, snap.docs) };
    }
    /** A dismissal is stored on the pair, so later detection does not raise it again. */
    async dismiss(actor, pairId, reason) {
        actor.require('lead.duplicate.review');
        const ref = this.store.doc(actor.workspaceId, 'leadDuplicates', pairId);
        return this.store.db.runTransaction(async (tx) => {
            const ctx = { store: this.store, settings: await this.settings.get(actor.workspaceId), now: this.clock.now() };
            const pair = await tx.get(ref);
            if (!pair.exists)
                throw (0, errors_1.notFound)('Duplicate review');
            const [a, b] = pair.get('leadIds');
            const records = [await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, a), await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, b)];
            for (const lead of records)
                actor.authorize('lead.duplicate.review', lead);
            if (pair.get('status') === 'dismissed')
                return { id: pairId, status: 'dismissed' };
            if (pair.get('status') !== 'pending')
                throw new errors_1.ApiError('CONFLICT', `This pair is already ${pair.get('status')}.`);
            tx.update(ref, { status: 'dismissed', decidedBy: actor.uid, decidedAt: (0, serialize_1.ts)(ctx.now), reason });
            for (const lead of records) {
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'duplicate_resolved', 'Reviewed as not a duplicate', { pairId, reason });
            }
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.duplicate_dismissed', details: { leadIds: [a, b], reason } });
            return { id: pairId, status: 'dismissed' };
        });
    }
    async merge(actor, pairId, dto) {
        actor.require('lead.merge');
        const pairRef = this.store.doc(actor.workspaceId, 'leadDuplicates', pairId);
        const mergeRef = this.store.doc(actor.workspaceId, 'leadMerges', pairId);
        await this.store.db.runTransaction(async (tx) => {
            const settings = await this.settings.getInTx(tx, actor.workspaceId);
            const ctx = { store: this.store, settings, now: this.clock.now() };
            const pair = await tx.get(pairRef);
            if (!pair.exists)
                throw (0, errors_1.notFound)('Duplicate review');
            const ids = pair.get('leadIds');
            if (!ids.includes(dto.survivorId))
                throw (0, errors_1.invalid)('The surviving lead must be one of the pair.');
            const loserId = ids.find((id) => id !== dto.survivorId);
            const previous = await tx.get(mergeRef);
            if (previous.exists && previous.get('survivorId') === dto.survivorId)
                return; // retry of a committed merge
            if (pair.get('status') !== 'pending')
                throw new errors_1.ApiError('CONFLICT', `This pair is already ${pair.get('status')}.`);
            const survivor = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, dto.survivorId);
            const loser = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, loserId);
            actor.authorize('lead.merge', survivor);
            actor.authorize('lead.merge', loser);
            (0, lead_domain_1.assertWritable)(survivor);
            (0, lead_domain_1.assertWritable)(loser);
            (0, lead_domain_1.assertRevision)(survivor, dto.survivorRevision);
            (0, lead_domain_1.assertRevision)(loser, dto.otherRevision);
            if (loser.convertedClientId && loser.convertedClientId !== survivor.convertedClientId) {
                throw new errors_1.ApiError('CONFLICT', 'The record being merged away is linked to a different Client. Review the linked Clients before merging.', { survivorClientId: survivor.convertedClientId, otherClientId: loser.convertedClientId });
            }
            const survivorPending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, survivor.id);
            const loserPending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, loser.id);
            const otherPairs = await tx.get(this.store.col(actor.workspaceId, 'leadDuplicates')
                .where('leadIds', 'array-contains', loser.id).limit(100));
            const carried = [];
            for (const doc of otherPairs.docs) {
                if (doc.id === pairId)
                    continue;
                const other = doc.get('leadIds').find((id) => id !== loser.id);
                const ref = this.store.doc(actor.workspaceId, 'leadDuplicates', (0, lead_domain_1.pairKey)(survivor.id, other));
                carried.push({ ref, exists: (await tx.get(ref)).exists, other, data: doc.data() });
            }
            // Merge field values: the survivor's value wins unless it is empty or the reviewer chose otherwise.
            const changes = {};
            for (const field of exports.MERGE_CHOICE_FIELDS) {
                const takeOther = dto.useOtherFor?.includes(field);
                const mine = survivor[field];
                const theirs = loser[field];
                if (takeOther || mine === null || mine === '' || mine === undefined)
                    changes[field] = theirs ?? null;
            }
            if (!dto.useOtherFor?.includes('notes') && survivor.notes && loser.notes && survivor.notes !== loser.notes) {
                changes.notes = `${survivor.notes}\n\n[Merged record]\n${loser.notes}`.slice(0, 10_000);
            }
            const merged = { ...survivor, ...changes };
            const keys = (0, lead_domain_1.derivedKeys)(merged, settings.defaultCountryCode);
            const consent = mergeConsent(survivor, loser, keys);
            const stagesEntered = { ...loser.stagesEntered, ...survivor.stagesEntered };
            for (const [stage, at] of Object.entries(loser.stagesEntered)) {
                ;
                stagesEntered[stage] = earliest(stagesEntered[stage] ?? null, at);
            }
            // Move pending work so it stays actionable; reminders are rescheduled for the survivor.
            const moved = loserPending.map((f) => ({
                ...f, leadId: survivor.id, ownerId: survivor.assignedTo ?? f.ownerId, scheduleVersion: f.scheduleVersion + 1,
                originalLeadId: f.originalLeadId ?? loser.id,
            }));
            for (const f of moved) {
                tx.update(this.store.doc(actor.workspaceId, 'leadFollowUps', f.id), {
                    leadId: f.leadId, ownerId: f.ownerId, scheduleVersion: f.scheduleVersion, originalLeadId: f.originalLeadId, updatedAt: (0, serialize_1.ts)(ctx.now),
                });
                (0, lead_domain_1.scheduleFollowUpJobs)(tx, ctx, actor.workspaceId, f);
            }
            // Every contact key of either record now resolves to the survivor.
            const allKeys = [...(0, lead_domain_1.matchKeyRefs)(this.store, actor.workspaceId, loser), ...(0, lead_domain_1.matchKeyRefs)(this.store, actor.workspaceId, survivor),
                ...(0, lead_domain_1.matchKeyRefs)(this.store, actor.workspaceId, keys)];
            for (const key of new Map(allKeys.map((k) => [k.ref.path, k])).values()) {
                tx.set(key.ref, { workspaceId: actor.workspaceId, type: key.type, leadIds: firestore_1.FieldValue.arrayRemove(loser.id) }, { merge: true });
                tx.set(key.ref, { leadIds: firestore_1.FieldValue.arrayUnion(survivor.id) }, { merge: true });
            }
            for (const item of carried) {
                if (!item.exists && item.data.status !== 'superseded') {
                    tx.set(item.ref, { ...item.data, leadIds: [survivor.id, item.other].sort() });
                }
            }
            for (const doc of otherPairs.docs)
                if (doc.id !== pairId)
                    tx.update(doc.ref, { status: 'superseded' });
            tx.update(pairRef, { status: 'merged', decidedBy: actor.uid, decidedAt: (0, serialize_1.ts)(ctx.now), reason: dto.reason });
            tx.set(mergeRef, {
                workspaceId: actor.workspaceId, survivorId: survivor.id, loserId: loser.id, reviewerId: actor.uid,
                reason: dto.reason, state: 'in_progress', moved: 0, createdAt: (0, serialize_1.ts)(ctx.now), completedAt: null,
            });
            (0, enqueue_1.enqueueJob)(tx, this.store, actor.workspaceId, 'merge_batch', { mergeId: pairId }, { now: ctx.now, dueAt: new Date(ctx.now.getTime() + 30_000), id: `merge-${pairId}` });
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, survivor.id, actor.activityActor(), 'merged', `Merged a duplicate record (${loser.name})`, { mergedLeadId: loser.id, reason: dto.reason });
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
                action: 'lead.merged', leadId: survivor.id, details: { mergedLeadId: loser.id, reason: dto.reason, useOtherFor: dto.useOtherFor ?? [] },
            });
            // The loser becomes a pointer to the canonical record.
            tx.update(this.store.doc(actor.workspaceId, 'leads', loser.id), {
                mergedIntoId: survivor.id, archived: true, archivedAt: (0, serialize_1.ts)(ctx.now), archivedBy: actor.uid, archiveReason: 'merged',
                isOpen: false, nextFollowUpAt: null, primaryFollowUpId: null, emailKey: null, phoneKey: null,
                revision: loser.revision + 1, updatedAt: (0, serialize_1.ts)(ctx.now),
            });
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, survivor, {
                ...changes,
                ...keys,
                consent,
                consentStatus: (0, lead_domain_1.consentSummary)(consent, merged.preferredChannel),
                qualification: { ...loser.qualification, ...survivor.qualification },
                intentSignals: [...new Set([...survivor.intentSignals, ...loser.intentSignals])],
                engagement: {
                    replies: survivor.engagement.replies + loser.engagement.replies,
                    meetings: survivor.engagement.meetings + loser.engagement.meetings,
                    formCompletions: survivor.engagement.formCompletions + loser.engagement.formCompletions,
                    interactions: survivor.engagement.interactions + loser.engagement.interactions,
                },
                stagesEntered,
                firstResponseAt: earliest(survivor.firstResponseAt, loser.firstResponseAt),
                lastContactedAt: latest(survivor.lastContactedAt, loser.lastContactedAt),
                lastAnsweredCallAt: latest(survivor.lastAnsweredCallAt, loser.lastAnsweredCallAt),
                lastCustomerReplyAt: latest(survivor.lastCustomerReplyAt, loser.lastCustomerReplyAt),
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
                noFollowUpReason: survivorPending.length + moved.length ? null : survivor.noFollowUpReason,
                isOpen: (0, lead_types_1.isOpenStage)(survivor.status),
                ...(0, lead_domain_1.nextFollowUp)([...survivorPending, ...moved]),
            }, actor.origin());
        });
        await this.processMerge(actor.workspaceId, pairId);
        const mergeDoc = await mergeRef.get();
        return (0, serialize_1.serialize)({ id: pairId, survivorId: mergeDoc.get('survivorId'), mergedLeadId: mergeDoc.get('loserId'), state: mergeDoc.get('state') });
    }
    /**
     * Re-parents child records in batches. Safe to repeat after a crash: each query
     * only returns records that still point at the merged-away lead.
     */
    async processMerge(workspaceId, mergeId, maxBatches = 1000) {
        const mergeRef = this.store.doc(workspaceId, 'leadMerges', mergeId);
        const merge = await mergeRef.get();
        if (!merge.exists || merge.get('state') === 'done')
            return true;
        const survivorId = merge.get('survivorId');
        const loserId = merge.get('loserId');
        let batches = 0;
        for (const name of CHILD_COLLECTIONS) {
            for (;;) {
                if (batches >= maxBatches)
                    return false;
                const snap = await this.store.col(workspaceId, name).where('leadId', '==', loserId).limit(MERGE_BATCH).get();
                if (snap.empty)
                    break;
                const batch = this.store.db.batch();
                for (const doc of snap.docs) {
                    const update = { leadId: survivorId, originalLeadId: doc.get('originalLeadId') ?? loserId };
                    // Anything approved or queued for the old record needs a fresh human decision.
                    if (name === 'leadDrafts' && doc.get('status') === 'approved')
                        Object.assign(update, { status: 'draft', approval: null });
                    if (name === 'leadDeliveries' && doc.get('status') === 'queued')
                        Object.assign(update, { status: 'cancelled', error: 'lead_merged' });
                    if (name === 'leadEnrollments' && doc.get('status') === 'active')
                        Object.assign(update, { status: 'cancelled', stopReason: 'lead_merged' });
                    batch.update(doc.ref, update);
                }
                batch.update(mergeRef, { moved: firestore_1.FieldValue.increment(snap.size) });
                await batch.commit();
                batches++;
            }
        }
        await mergeRef.update({ state: 'done', completedAt: (0, serialize_1.ts)(this.clock.now()) });
        return true;
    }
};
exports.DuplicatesService = DuplicatesService;
exports.DuplicatesService = DuplicatesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store,
        settings_service_1.SettingsService,
        leads_service_1.LeadsService,
        audit_service_1.AuditService,
        clock_1.Clock])
], DuplicatesService);
//# sourceMappingURL=duplicates.service.js.map