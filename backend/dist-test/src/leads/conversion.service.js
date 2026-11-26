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
exports.ConversionService = exports.REQUIRED_CLIENT_FIELDS = void 0;
exports.buildClientFields = buildClientFields;
const common_1 = require("@nestjs/common");
const firestore_1 = require("firebase-admin/firestore");
const audit_service_1 = require("../audit/audit.service");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const hash_1 = require("../common/hash");
const serialize_1 = require("../common/serialize");
const store_1 = require("../data/store");
const enqueue_1 = require("../jobs/enqueue");
const notify_1 = require("../notifications/notify");
const settings_service_1 = require("../settings/settings.service");
const lead_domain_1 = require("./lead-domain");
const stages_1 = require("./stages");
const leads_service_1 = require("./leads.service");
/** The legacy Client type requires all five; none is ever invented. */
exports.REQUIRED_CLIENT_FIELDS = ['name', 'company', 'email', 'phone', 'industry'];
function buildClientFields(lead, overrides) {
    const values = {};
    const missing = {};
    for (const field of exports.REQUIRED_CLIENT_FIELDS) {
        const value = (overrides?.[field] ?? lead[field] ?? '').toString().trim();
        if (value)
            values[field] = value;
        else
            missing[`client.${field}`] = `The Client record needs a ${field}.`;
    }
    return { values, missing };
}
let ConversionService = class ConversionService {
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
    async assertMembershipUnchanged(tx, actor) {
        const member = await tx.get(this.store.member(actor.workspaceId, actor.uid));
        if (!member.exists || member.get('disabled') === true || member.get('role') !== actor.role) {
            throw (0, errors_1.forbidden)('Your workspace access changed. Sign in again.');
        }
    }
    async readClientInWorkspace(tx, workspaceId, clientId) {
        const snap = await tx.get(this.store.clients().doc((0, store_1.safeId)(clientId)));
        if (!snap.exists || snap.get('workspaceId') !== workspaceId)
            throw (0, errors_1.notFound)('Client');
        return snap;
    }
    async convert(actor, leadId, dto, options = {}) {
        actor.require('lead.convert');
        const activityActor = options.activityActor ?? actor.activityActor();
        const origin = options.origin ?? actor.origin();
        return this.store.db.runTransaction(async (tx) => {
            const ctx = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() };
            if (options.effect) {
                const done = await tx.get(options.effect.ref);
                if (done.exists)
                    return { leadId, clientId: done.get('clientId') ?? '', alreadyConverted: true, linkedExisting: false, skippedByEffect: true };
            }
            await this.assertMembershipUnchanged(tx, actor);
            const lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, leadId);
            actor.authorize('lead.convert', lead);
            (0, lead_domain_1.assertWritable)(lead);
            if (lead.convertedClientId) {
                if (options.effect)
                    tx.set(options.effect.ref, { ...options.effect.data, clientId: lead.convertedClientId, outcome: 'already_converted' });
                return { leadId, clientId: lead.convertedClientId, alreadyConverted: true, linkedExisting: false };
            }
            (0, lead_domain_1.assertNotArchived)(lead);
            (0, lead_domain_1.assertRevision)(lead, dto.revision);
            if (options.requireRequest && lead.conversionState !== 'requested') {
                throw new errors_1.ApiError('CONFLICT', 'There is no pending conversion request for this lead.');
            }
            const markingWon = lead.status !== 'won';
            if (markingWon) {
                if (!dto.markWon) {
                    throw new errors_1.ApiError('INVALID_TRANSITION', 'Record the lead as Won first, or choose "record Won and convert".');
                }
                actor.authorize('lead.transition', lead);
                (0, stages_1.assertTransition)(lead.status, 'won', actor.allows('lead.transition.skip', lead));
            }
            const existing = dto.existingClientId
                ? await this.readClientInWorkspace(tx, actor.workspaceId, dto.existingClientId)
                : null;
            const assignedPM = dto.client?.assignedPM;
            if (assignedPM && !existing) {
                const pm = await tx.get(this.store.member(actor.workspaceId, assignedPM));
                if (!pm.exists || !['project_manager', 'admin'].includes(pm.get('role'))) {
                    throw (0, errors_1.invalid)('The project manager must be a project manager or admin in this workspace.', { 'client.assignedPM': 'Not eligible.' });
                }
            }
            let clientData = null;
            if (!existing) {
                const { values, missing } = buildClientFields(lead, dto.client);
                if (Object.keys(missing).length) {
                    throw (0, errors_1.invalid)('Complete the required Client details, or link an existing Client.', missing);
                }
                clientData = {
                    ...values,
                    status: ctx.settings.conversion.newClientStatus,
                    onboardingStage: ctx.settings.conversion.newClientOnboardingStage,
                    ...(dto.client?.address ? { address: dto.client.address } : {}),
                    ...(assignedPM ? { assignedPM } : {}),
                    ...(dto.client?.confirmedTotalValue != null ? { totalValue: dto.client.confirmedTotalValue } : {}),
                    workspaceId: actor.workspaceId,
                    // Same convention as the existing clientsService.
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                };
            }
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, leadId);
            // ── writes only below ──
            const clientRef = existing ? existing.ref : this.store.clients().doc();
            if (clientData)
                tx.create(clientRef, clientData);
            if (markingWon) {
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, activityActor, 'stage_changed', `Stage changed from ${lead.status} to won`, { from: lead.status, to: 'won', reason: 'Recorded with conversion' });
                (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                    type: 'lead.status_changed', leadId, origin, before: { status: lead.status }, after: { status: 'won' },
                }, ctx.now);
            }
            (0, lead_domain_1.cancelFollowUps)(tx, ctx, pending.filter((f) => f.type !== 'onboarding'), 'Converted to a Client', activityActor);
            const remaining = pending.filter((f) => f.type === 'onboarding');
            const eventId = `converted-${leadId}`;
            if (ctx.settings.conversion.createOnboardingTask) {
                // The ID derives from the conversion event, so onboarding is created once.
                remaining.push((0, lead_domain_1.createFollowUp)(tx, ctx, actor.workspaceId, leadId, {
                    id: `onboarding-${(0, hash_1.stableId)(actor.workspaceId, eventId)}`,
                    type: 'onboarding',
                    title: `Onboard ${lead.company}`,
                    dueAt: new Date(ctx.now.getTime() + ctx.settings.conversion.onboardingTaskDueDays * lead_domain_1.DAY_MS),
                    ownerId: assignedPM ?? lead.assignedTo ?? actor.uid,
                }, activityActor, origin));
            }
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, activityActor, 'converted', existing ? 'Linked to an existing Client' : 'Converted to a new Client', { clientId: clientRef.id, linkedExisting: Boolean(existing) }, ctx.now, eventId);
            (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                id: eventId, type: 'lead.converted', leadId, origin, after: { clientId: clientRef.id, status: 'won' },
            }, ctx.now);
            this.audit.record(tx, actor.workspaceId, activityActor, {
                action: 'lead.converted', leadId, details: { clientId: clientRef.id, linkedExisting: Boolean(existing), authorizedBy: actor.uid },
            });
            if (lead.conversionRequest && lead.conversionState === 'requested' && lead.conversionRequest.requestedBy !== actor.uid) {
                (0, notify_1.writeNotification)(tx, this.store, actor.workspaceId, lead.conversionRequest.requestedBy, {
                    kind: 'conversion_decided', title: 'Conversion approved', body: `${lead.company} is now a Client.`, leadId,
                }, `${eventId}:decision`, ctx.now);
            }
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                status: 'won',
                stageEnteredAt: markingWon ? (0, serialize_1.ts)(ctx.now) : lead.stageEnteredAt,
                stagesEntered: { ...lead.stagesEntered, won: lead.stagesEntered.won ?? (0, serialize_1.ts)(ctx.now) },
                convertedClientId: clientRef.id,
                convertedAt: (0, serialize_1.ts)(ctx.now),
                conversionState: 'converted',
                conversionRequest: lead.conversionRequest
                    ? { ...lead.conversionRequest, decidedBy: actor.uid, decidedAt: (0, serialize_1.ts)(ctx.now) }
                    : null,
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
                ...(0, lead_domain_1.nextFollowUp)(remaining),
            }, origin);
            if (options.effect)
                tx.set(options.effect.ref, { ...options.effect.data, clientId: clientRef.id, outcome: 'converted' });
            return { leadId, clientId: clientRef.id, alreadyConverted: false, linkedExisting: Boolean(existing) };
        });
    }
    async requestConversion(actor, leadId, dto, options = {}) {
        actor.require('lead.convert.request');
        const activityActor = options.activityActor ?? actor.activityActor();
        const origin = options.origin ?? actor.origin();
        return this.store.db.runTransaction(async (tx) => {
            const ctx = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() };
            if (options.effect) {
                const done = await tx.get(options.effect.ref);
                if (done.exists)
                    return { leadId, conversionState: done.get('conversionState'), clientId: null, skippedByEffect: true };
            }
            await this.assertMembershipUnchanged(tx, actor);
            const lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, leadId);
            actor.authorize('lead.convert.request', lead);
            (0, lead_domain_1.assertWritable)(lead);
            const finish = (conversionState) => {
                if (options.effect)
                    tx.set(options.effect.ref, { ...options.effect.data, conversionState });
                return { leadId, conversionState, clientId: lead.convertedClientId };
            };
            if (lead.convertedClientId)
                return finish('converted');
            if (lead.conversionState === 'requested')
                return finish('requested');
            (0, lead_domain_1.assertNotArchived)(lead);
            (0, lead_domain_1.assertRevision)(lead, dto.revision);
            const markingWon = lead.status !== 'won';
            if (markingWon) {
                if (!dto.markWon)
                    throw new errors_1.ApiError('INVALID_TRANSITION', 'Record the lead as Won before requesting conversion.');
                actor.authorize('lead.transition', lead);
                (0, stages_1.assertTransition)(lead.status, 'won', actor.allows('lead.transition.skip', lead));
            }
            if (dto.existingClientId)
                await this.readClientInWorkspace(tx, actor.workspaceId, dto.existingClientId);
            if (markingWon) {
                (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, activityActor, 'stage_changed', `Stage changed from ${lead.status} to won`, { from: lead.status, to: 'won', reason: 'Recorded with conversion request' });
                (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                    type: 'lead.status_changed', leadId, origin, before: { status: lead.status }, after: { status: 'won' },
                }, ctx.now);
            }
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, activityActor, 'conversion_requested', 'Conversion requested', { note: dto.note ?? null });
            this.audit.record(tx, actor.workspaceId, activityActor, { action: 'lead.conversion_requested', leadId });
            (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                type: 'lead.conversion_requested', leadId, origin, after: { requestedBy: actor.uid },
            }, ctx.now);
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                status: 'won',
                stageEnteredAt: markingWon ? (0, serialize_1.ts)(ctx.now) : lead.stageEnteredAt,
                stagesEntered: { ...lead.stagesEntered, won: lead.stagesEntered.won ?? (0, serialize_1.ts)(ctx.now) },
                conversionState: 'requested',
                conversionRequest: {
                    requestedBy: actor.uid,
                    requestedAt: (0, serialize_1.ts)(ctx.now),
                    note: dto.note ?? null,
                    client: dto.client ? { ...dto.client } : null,
                    existingClientId: dto.existingClientId ?? null,
                },
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
            }, origin);
            return finish('requested');
        });
    }
    async decide(actor, leadId, dto) {
        actor.require('lead.convert');
        if (dto.decision === 'approve') {
            const lead = await this.leads.load(actor, leadId);
            const request = lead.conversionRequest;
            return this.convert(actor, leadId, {
                existingClientId: dto.existingClientId ?? request?.existingClientId ?? undefined,
                client: { ...(request?.client ?? {}), ...(dto.client ?? {}) },
            }, { requireRequest: !lead.convertedClientId });
        }
        if (!dto.reason?.trim())
            throw (0, errors_1.invalid)('Give a reason for rejecting the request.', { reason: 'Required.' });
        return this.store.db.runTransaction(async (tx) => {
            const ctx = { store: this.store, settings: await this.settings.getInTx(tx, actor.workspaceId), now: this.clock.now() };
            await this.assertMembershipUnchanged(tx, actor);
            const lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, leadId);
            actor.authorize('lead.convert', lead);
            (0, lead_domain_1.assertWritable)(lead);
            if (lead.conversionState !== 'requested' || !lead.conversionRequest) {
                throw new errors_1.ApiError('CONFLICT', 'There is no pending conversion request for this lead.');
            }
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'conversion_decided', 'Conversion request rejected', { decision: 'reject', reason: dto.reason });
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.conversion_rejected', leadId, details: { reason: dto.reason } });
            (0, notify_1.writeNotification)(tx, this.store, actor.workspaceId, lead.conversionRequest.requestedBy, {
                kind: 'conversion_decided', title: 'Conversion request rejected', body: `${lead.company}: ${dto.reason}`, leadId,
            }, `rejected:${leadId}:${lead.revision}`, ctx.now);
            (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                conversionState: 'rejected',
                conversionRequest: { ...lead.conversionRequest, decidedBy: actor.uid, decidedAt: (0, serialize_1.ts)(ctx.now), decisionReason: dto.reason },
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
            }, actor.origin());
            return { leadId, conversionState: 'rejected', clientId: null };
        });
    }
    /** Existing Clients that may already represent this lead, for the converter to choose from. */
    async candidates(actor, leadId) {
        const lead = await this.leads.load(actor, leadId);
        if (!actor.allows('lead.convert', lead) && !actor.allows('lead.convert.request', lead))
            throw (0, errors_1.forbidden)();
        const clients = this.store.clients().where('workspaceId', '==', actor.workspaceId);
        const queries = [['email', lead.email], ['phone', lead.phone], ['company', lead.company]]
            .filter(([, value]) => value)
            .map(([field, value]) => clients.where(field, '==', value).limit(10).get().then((s) => ({ field, docs: s.docs })));
        const found = new Map();
        for (const { field, docs } of await Promise.all(queries)) {
            for (const doc of docs) {
                const entry = found.get(doc.id) ?? {
                    id: doc.id,
                    ...(0, serialize_1.serialize)({ name: doc.get('name'), company: doc.get('company'), email: doc.get('email'), status: doc.get('status') }),
                    matchedOn: [],
                };
                entry.matchedOn.push(field);
                found.set(doc.id, entry);
            }
        }
        const settings = await this.settings.get(actor.workspaceId);
        const { missing } = buildClientFields(lead, undefined);
        return {
            items: [...found.values()],
            missingFields: Object.keys(missing).map((k) => k.replace('client.', '')),
            defaults: settings.conversion,
            policyApproved: Boolean(settings.policyApprovals.onboardingDefaults),
        };
    }
};
exports.ConversionService = ConversionService;
exports.ConversionService = ConversionService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store,
        settings_service_1.SettingsService,
        leads_service_1.LeadsService,
        audit_service_1.AuditService,
        clock_1.Clock])
], ConversionService);
//# sourceMappingURL=conversion.service.js.map