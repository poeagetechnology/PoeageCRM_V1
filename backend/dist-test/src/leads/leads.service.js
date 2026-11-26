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
exports.LeadsService = void 0;
exports.redactedCandidates = redactedCandidates;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const calendar_1 = require("../common/calendar");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const hash_1 = require("../common/hash");
const normalize_1 = require("../common/normalize");
const pagination_1 = require("../common/pagination");
const serialize_1 = require("../common/serialize");
const store_1 = require("../data/store");
const enqueue_1 = require("../jobs/enqueue");
const settings_service_1 = require("../settings/settings.service");
const membership_service_1 = require("../workspace/membership.service");
const lead_domain_1 = require("./lead-domain");
const lead_types_1 = require("./lead.types");
const stages_1 = require("./stages");
function redactedCandidates(candidates, viewer) {
    const visible = candidates.filter((c) => viewer?.allows('lead.read', c.lead));
    return {
        candidates: visible.map((c) => ({
            id: c.lead.id, name: c.lead.name, company: c.lead.company, status: c.lead.status, matchedOn: c.matchedOn,
        })),
        hiddenCount: candidates.length - visible.length,
    };
}
let LeadsService = class LeadsService {
    store;
    settings;
    members;
    audit;
    clock;
    constructor(store, settings, members, audit, clock) {
        this.store = store;
        this.settings = settings;
        this.members = members;
        this.audit = audit;
        this.clock = clock;
    }
    async context(workspaceId) {
        return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() };
    }
    view(lead, actor, settings) {
        const { searchPrefixes, nameKey, companyKey, emailKey, phoneKey, ...rest } = lead;
        void searchPrefixes;
        void nameKey;
        void companyKey;
        void emailKey;
        void phoneKey;
        const open = (0, lead_types_1.isOpenStage)(lead.status);
        const can = (p) => !lead.mergedIntoId && actor.allows(p, lead);
        const claimable = !lead.assignedTo && !lead.archived && !lead.mergedIntoId && actor.can('lead.claim') && actor.can('queue.view');
        return {
            ...(0, serialize_1.serialize)(rest),
            needsNextAction: open && !lead.archived && !lead.nextFollowUpAt && !lead.noFollowUpReason,
            overdue: Boolean(lead.nextFollowUpAt && lead.nextFollowUpAt.toDate() < this.clock.now() && !lead.archived),
            allowedStatuses: can('lead.transition') && !lead.archived ? (0, stages_1.allowedTargets)(lead.status, actor.allows('lead.transition.skip', lead)) : [],
            reopenStatuses: can('lead.transition') && !lead.archived && lead.status === 'lost' ? stages_1.REOPEN_TARGETS : [],
            actions: {
                edit: can('lead.edit') && !lead.archived,
                archive: can('lead.archive'),
                assign: !lead.mergedIntoId && !lead.archived && actor.can('lead.assign')
                    && (lead.assignedTo ? actor.allows('lead.assign', lead) : actor.can('queue.view')),
                claim: claimable,
                activity: can('lead.activity') && !lead.archived,
                followUp: can('lead.followup') && !lead.archived,
                convert: can('lead.convert') && !lead.convertedClientId && !lead.archived,
                requestConversion: can('lead.convert.request') && !lead.convertedClientId && !lead.archived && !actor.allows('lead.convert', lead),
                research: can('research.run') && !lead.archived && settings.ai.enabled,
                reviewResearch: can('research.review') && !lead.archived,
                draft: can('draft.create') && !lead.archived,
                approveDraft: can('draft.approve') && !lead.archived,
                sendDraft: can('draft.send') && !lead.archived,
                enroll: can('sequence.enroll') && !lead.archived && settings.features.sequences,
            },
        };
    }
    /** Reads one record, hiding anything outside the caller's scope. */
    async load(actor, leadId) {
        const snap = await this.store.doc(actor.workspaceId, 'leads', leadId).get();
        const data = snap.data();
        if (!data || data.workspaceId !== actor.workspaceId)
            throw (0, errors_1.notFound)('Lead');
        const lead = { id: snap.id, ...data };
        actor.authorize('lead.read', lead);
        return lead;
    }
    async get(actor, leadId) {
        const lead = await this.load(actor, leadId);
        const settings = await this.settings.get(actor.workspaceId);
        return this.view(lead, actor, settings);
    }
    // ─── Listing ────────────────────────────────────────────
    /**
     * Builds queries already restricted to the caller's scope, before pagination or
     * aggregation. Several disjoint queries are returned when a scope spans more
     * owners than one "in" clause allows.
     */
    scopedQueries(actor, filter, settings) {
        actor.require('lead.read');
        let sort = {
            field: filter.sort ?? 'updatedAt',
            direction: filter.order ?? (filter.sort === 'nextFollowUpAt' ? 'asc' : 'desc'),
        };
        let base = this.store.col(actor.workspaceId, 'leads').where('archived', '==', filter.archived === 'true');
        if (filter.status === 'open')
            base = base.where('isOpen', '==', true);
        else if (filter.status)
            base = base.where('status', '==', filter.status);
        if (filter.source)
            base = base.where('source', '==', filter.source);
        if (filter.priority)
            base = base.where('priority', '==', filter.priority);
        if (filter.search) {
            const text = filter.search.trim();
            if (text.includes('@')) {
                base = base.where('emailKey', '==', (0, normalize_1.normalizeEmail)(text) ?? '\u0000no-match');
            }
            else if (/^\+?[\d\s().-]{7,}$/.test(text)) {
                base = base.where('phoneKey', '==', (0, normalize_1.normalizePhone)(text, settings.defaultCountryCode) ?? '\u0000no-match');
            }
            else {
                const term = (0, normalize_1.normalizeText)(text).slice(0, normalize_1.SEARCH_PREFIX_MAX).trimEnd();
                if (term)
                    base = base.where('searchPrefixes', 'array-contains', term);
            }
        }
        if (filter.due) {
            const now = this.clock.now();
            if (filter.due === 'none') {
                base = base.where('nextFollowUpAt', '==', null);
                if (sort.field === 'nextFollowUpAt')
                    sort = { field: 'updatedAt', direction: 'desc' };
            }
            else {
                // Firestore requires the range field to be the first sort field.
                sort = { field: 'nextFollowUpAt', direction: filter.sort === 'nextFollowUpAt' && filter.order ? filter.order : 'asc' };
                if (filter.due === 'overdue') {
                    base = base.where('nextFollowUpAt', '<', (0, serialize_1.ts)(now));
                }
                else {
                    const { start, end } = (0, calendar_1.dayBounds)(now, settings.calendar.timezone);
                    const to = filter.due === 'today' ? end : new Date(start.getTime() + 7 * 86_400_000);
                    base = base.where('nextFollowUpAt', '>=', (0, serialize_1.ts)(start)).where('nextFollowUpAt', '<', (0, serialize_1.ts)(to));
                }
            }
        }
        const scope = actor.scope('lead.read');
        const owner = filter.owner === 'me' ? actor.uid : filter.owner;
        if (scope === 'workspace') {
            if (owner === 'unassigned')
                return { queries: [base.where('assignedTo', '==', null)], sort };
            return { queries: [owner ? base.where('assignedTo', '==', owner) : base], sort };
        }
        const allowed = scope === 'team' ? actor.teamMemberIds : [actor.uid];
        const seesQueue = actor.can('queue.view');
        if (owner === 'unassigned') {
            return { queries: seesQueue ? [base.where('assignedTo', '==', null)] : [], sort };
        }
        if (owner) {
            return { queries: allowed.includes(owner) ? [base.where('assignedTo', '==', owner)] : [], sort };
        }
        const queries = [];
        for (let i = 0; i < allowed.length; i += 30) {
            const chunk = allowed.slice(i, i + 30);
            queries.push(chunk.length === 1 ? base.where('assignedTo', '==', chunk[0]) : base.where('assignedTo', 'in', chunk));
        }
        if (seesQueue)
            queries.push(base.where('assignedTo', '==', null));
        return { queries, sort };
    }
    async list(actor, filter) {
        const settings = await this.settings.get(actor.workspaceId);
        const { queries, sort } = this.scopedQueries(actor, filter, settings);
        const page = await (0, pagination_1.pageQueries)(queries, sort, filter.cursor, filter.pageSize ?? pagination_1.DEFAULT_PAGE_SIZE);
        const items = page.items
            .map((d) => ({ id: d.id, ...d.data() }))
            // Defence in depth: never return a record the policy would hide.
            .filter((lead) => actor.allows('lead.read', lead))
            .map((lead) => this.view(lead, actor, settings));
        return { ...page, items };
    }
    // ─── Creation ───────────────────────────────────────────
    async create(actor, dto) {
        actor.require('lead.create');
        const { acknowledgeDuplicates, assignedTo, status: _status, ...data } = dto;
        const ownerId = await this.initialOwner(actor, assignedTo);
        await this.assertKnownSource(actor.workspaceId, data.source ?? 'manual');
        const result = await this.createRecord({
            workspaceId: actor.workspaceId,
            data,
            ownerId,
            createdBy: actor.uid,
            activityActor: actor.activityActor(),
            origin: actor.origin(),
            duplicatePolicy: 'require',
            acknowledged: acknowledgeDuplicates,
            viewer: actor,
        });
        const settings = await this.settings.get(actor.workspaceId);
        return {
            lead: this.view(result.lead, actor, settings),
            duplicates: redactedCandidates(result.duplicates, actor),
        };
    }
    async assertKnownSource(workspaceId, source) {
        const sources = await this.settings.sources(workspaceId);
        if (!sources.some((s) => s.id === source && s.active)) {
            throw (0, errors_1.invalid)('Unknown or inactive lead source.', { source: 'Choose a configured source.' });
        }
    }
    async initialOwner(actor, requested) {
        // Own-scope users keep what they create unless they explicitly leave it in the queue.
        if (requested === undefined)
            return actor.scope('lead.create') === 'workspace' ? null : actor.uid;
        if (requested === null || requested === '') {
            if (actor.scope('lead.create') !== 'workspace' && !actor.can('queue.view')) {
                throw (0, errors_1.forbidden)('You cannot place leads in the unassigned queue.');
            }
            return null;
        }
        if (requested !== actor.uid) {
            actor.require('lead.assign');
            if (actor.scope('lead.assign') === 'team' && !actor.teamMemberIds.includes(requested)) {
                throw (0, errors_1.forbidden)('You can only assign leads within your team.');
            }
        }
        await this.assertEligibleOwner(actor.workspaceId, requested);
        return requested;
    }
    async assertEligibleOwner(workspaceId, uid) {
        const eligible = await this.members.eligibleOwners(workspaceId);
        if (!eligible.some((m) => m.uid === uid)) {
            throw (0, errors_1.invalid)('That person cannot own leads in this workspace.', { assignedTo: 'Choose an eligible owner.' });
        }
    }
    /** Single creation path for manual entry, website intake and CSV import. */
    async createRecord(command) {
        const { workspaceId, data } = command;
        const ref = command.leadId
            ? this.store.doc(workspaceId, 'leads', command.leadId)
            : this.store.col(workspaceId, 'leads').doc();
        return this.store.db.runTransaction(async (tx) => {
            const ctx = { store: this.store, settings: await this.settings.getInTx(tx, workspaceId), now: this.clock.now() };
            if (command.leadId) {
                const existing = await tx.get(ref);
                if (existing.exists) {
                    return { lead: { id: ref.id, ...existing.data() }, duplicates: [], existed: true };
                }
            }
            const keys = (0, lead_domain_1.derivedKeys)({ name: data.name, company: data.company, email: data.email ?? null, phone: data.phone ?? null }, ctx.settings.defaultCountryCode);
            const duplicates = await (0, lead_domain_1.findDuplicatesInTx)(tx, this.store, workspaceId, keys);
            if (duplicates.length && command.duplicatePolicy === 'require' && !command.acknowledged) {
                throw new errors_1.ApiError('DUPLICATE_REVIEW_REQUIRED', 'Possible duplicates exist. Review them before creating this lead.', redactedCandidates(duplicates, command.viewer));
            }
            // Suppression is keyed by contact, so an opt-out also applies to later records.
            const suppressed = [];
            for (const [channel, key] of [['email', keys.emailKey], ['phone', keys.phoneKey], ['whatsapp', keys.phoneKey]]) {
                if (!key)
                    continue;
                const snap = await tx.get(this.store.doc(workspaceId, 'leadSuppression', (0, hash_1.stableId)(channel, key)));
                if (snap.exists)
                    suppressed.push(channel);
            }
            const consent = (0, lead_domain_1.emptyConsent)();
            for (const grant of command.intakeConsent ?? []) {
                consent[grant.channel] = { status: 'granted', source: grant.source, updatedAt: (0, serialize_1.ts)(ctx.now) };
            }
            for (const channel of suppressed) {
                consent[channel] = { status: 'opted_out', source: 'suppression_list', updatedAt: (0, serialize_1.ts)(ctx.now) };
            }
            const intentSignals = new Set(data.intentSignals ?? []);
            const formCompletions = command.intake ? 1 : 0;
            const noteQualification = data.qualification ?? {};
            const base = {
                workspaceId,
                name: data.name,
                company: data.company,
                contactRole: data.contactRole ?? null,
                email: data.email ? data.email.trim().toLowerCase() : null,
                phone: data.phone ?? null,
                website: data.website ?? null,
                industry: data.industry ?? null,
                region: data.region ?? null,
                serviceInterest: data.serviceInterest ?? null,
                source: data.source ?? 'manual',
                sourceDetail: data.sourceDetail ?? null,
                campaignId: data.campaignId ?? null,
                status: 'new',
                isOpen: true,
                priority: data.priority ?? 'medium',
                score: 0,
                scoreVersion: '',
                scoreBreakdown: undefined,
                estimatedValue: data.estimatedValue ?? null,
                currency: data.estimatedValue != null ? data.currency ?? 'INR' : data.currency ?? null,
                assignedTo: command.ownerId,
                nextFollowUpAt: null,
                primaryFollowUpId: null,
                lastContactedAt: null,
                firstResponseAt: null,
                lastAnsweredCallAt: null,
                lastCustomerReplyAt: null,
                lastActivityAt: (0, serialize_1.ts)(ctx.now),
                firstResponseDueAt: (0, serialize_1.ts)((0, lead_domain_1.firstResponseDue)(ctx.now, ctx.settings)),
                slaBreachedAt: null,
                engagement: { replies: 0, meetings: 0, formCompletions, interactions: formCompletions },
                intentSignals: [...intentSignals],
                consent,
                consentStatus: (0, lead_domain_1.consentSummary)(consent, data.preferredChannel ?? null),
                preferredChannel: data.preferredChannel ?? null,
                notes: data.notes ?? null,
                qualification: { ...noteQualification },
                proposal: null,
                negotiation: null,
                noFollowUpReason: data.noFollowUpReason ?? null,
                lossReason: null,
                lossNote: null,
                stagesEntered: { new: (0, serialize_1.ts)(ctx.now) },
                stageEnteredAt: (0, serialize_1.ts)(ctx.now),
                convertedClientId: null,
                convertedAt: null,
                conversionState: 'none',
                conversionRequest: null,
                archived: false,
                archivedAt: null,
                archivedBy: null,
                archiveReason: null,
                mergedIntoId: null,
                isTest: data.isTest ?? false,
                ...keys,
                intake: command.intake ?? null,
                importId: command.importId ?? null,
                revision: 1,
                createdBy: command.createdBy,
                createdAt: (0, serialize_1.ts)(ctx.now),
                updatedAt: (0, serialize_1.ts)(ctx.now),
            };
            const scored = (0, lead_domain_1.scoreChanges)(0, base, ctx.settings);
            const lead = { ...base, ...scored.changes };
            tx.create(ref, lead);
            (0, lead_domain_1.writeActivity)(tx, ctx, workspaceId, ref.id, command.activityActor, 'created', `Lead captured from ${lead.source}`, { source: lead.source, campaignId: lead.campaignId });
            if (command.intake) {
                (0, lead_domain_1.writeActivity)(tx, ctx, workspaceId, ref.id, command.activityActor, 'intake', 'Intake form submitted', { formId: command.intake.formId });
            }
            tx.set(this.store.col(workspaceId, 'leadTouches').doc(), {
                workspaceId, leadId: ref.id, source: lead.source, sourceDetail: lead.sourceDetail, campaignId: lead.campaignId,
                utm: command.utm ?? {}, occurredAt: (0, serialize_1.ts)(ctx.now), createdAt: (0, serialize_1.ts)(ctx.now),
            });
            (0, lead_domain_1.writeMatchKeys)(tx, this.store, workspaceId, ref.id, { emailKey: null, phoneKey: null }, lead);
            (0, enqueue_1.emitEvent)(tx, this.store, workspaceId, {
                id: `created-${ref.id}`, type: 'lead.created', leadId: ref.id, origin: command.origin,
                after: { source: lead.source, status: lead.status, assignedTo: lead.assignedTo },
            }, ctx.now);
            if (lead.assignedTo) {
                (0, lead_domain_1.writeActivity)(tx, ctx, workspaceId, ref.id, command.activityActor, 'assigned', 'Owner assigned', { from: null, to: lead.assignedTo });
                if (lead.assignedTo !== command.createdBy) {
                    (0, enqueue_1.emitEvent)(tx, this.store, workspaceId, {
                        type: 'lead.assigned', leadId: ref.id, origin: command.origin,
                        before: { assignedTo: null }, after: { assignedTo: lead.assignedTo },
                    }, ctx.now);
                }
            }
            if (scored.crossed) {
                (0, enqueue_1.emitEvent)(tx, this.store, workspaceId, {
                    type: 'lead.score_threshold_crossed', leadId: ref.id, origin: command.origin,
                    before: { score: 0 }, after: { score: lead.score },
                }, ctx.now);
            }
            (0, lead_domain_1.writeDuplicateReviews)(tx, ctx, workspaceId, ref.id, duplicates.map((d) => ({ id: d.lead.id, matchedOn: d.matchedOn })), command.origin);
            (0, enqueue_1.enqueueJob)(tx, this.store, workspaceId, 'sla_check', { leadId: ref.id }, { now: ctx.now, dueAt: lead.firstResponseDueAt.toDate(), id: `sla-${ref.id}` });
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, workspaceId, ref.id, ctx.now);
            this.audit.record(tx, workspaceId, command.activityActor, {
                action: 'lead.created', leadId: ref.id, details: { source: lead.source, assignedTo: lead.assignedTo },
            });
            return { lead: { id: ref.id, ...lead }, duplicates, existed: false };
        });
    }
    // ─── Changes ────────────────────────────────────────────
    async update(actor, leadId, dto) {
        const { revision, qualification, ...fields } = dto;
        const settings = await this.settings.get(actor.workspaceId);
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.edit', revision);
            (0, lead_domain_1.assertNotArchived)(lead);
            if (fields.isTest !== undefined && actor.role !== 'admin' && fields.isTest !== lead.isTest) {
                throw (0, errors_1.forbidden)('Only an admin can mark a lead as a test record.');
            }
            const changes = {};
            for (const [key, value] of Object.entries(fields)) {
                if (value === undefined)
                    continue;
                if ((key === 'name' || key === 'company') && !value)
                    continue;
                if (JSON.stringify(lead[key]) !== JSON.stringify(value))
                    changes[key] = value;
            }
            if (typeof changes.email === 'string')
                changes.email = changes.email.toLowerCase();
            if (qualification) {
                const merged = { ...lead.qualification, ...qualification };
                if (JSON.stringify(merged) !== JSON.stringify(lead.qualification))
                    changes.qualification = merged;
            }
            const changedFields = Object.keys(changes);
            if (!changedFields.length)
                return lead;
            let duplicates = [];
            const identityChanged = ['name', 'company', 'email', 'phone'].some((f) => f in changes);
            if (identityChanged) {
                const keys = (0, lead_domain_1.derivedKeys)({
                    name: changes.name ?? lead.name,
                    company: changes.company ?? lead.company,
                    email: 'email' in changes ? changes.email : lead.email,
                    phone: 'phone' in changes ? changes.phone : lead.phone,
                }, ctx.settings.defaultCountryCode);
                Object.assign(changes, keys);
                if (keys.emailKey !== lead.emailKey || keys.phoneKey !== lead.phoneKey) {
                    const newKeys = {
                        emailKey: keys.emailKey !== lead.emailKey ? keys.emailKey : null,
                        phoneKey: keys.phoneKey !== lead.phoneKey ? keys.phoneKey : null,
                    };
                    duplicates = await (0, lead_domain_1.findDuplicatesInTx)(tx, this.store, actor.workspaceId, newKeys, leadId);
                    // A suppressed contact stays opted out when it is added to another lead.
                    const consent = { ...lead.consent };
                    let consentChanged = false;
                    for (const [channel, key] of [['email', newKeys.emailKey], ['phone', newKeys.phoneKey], ['whatsapp', newKeys.phoneKey]]) {
                        if (!key)
                            continue;
                        const suppressed = await tx.get(this.store.doc(actor.workspaceId, 'leadSuppression', (0, hash_1.stableId)(channel, key)));
                        if (suppressed.exists) {
                            consent[channel] = { status: 'opted_out', source: 'suppression_list', updatedAt: (0, serialize_1.ts)(ctx.now) };
                            consentChanged = true;
                        }
                        else if (consent[channel].status === 'granted') {
                            // Permission was given for the old address or number.
                            consent[channel] = { status: 'unknown', source: 'contact_changed', updatedAt: (0, serialize_1.ts)(ctx.now) };
                            consentChanged = true;
                        }
                    }
                    if (consentChanged)
                        changes.consent = consent;
                }
            }
            if ('preferredChannel' in changes || changes.consent) {
                changes.consentStatus = (0, lead_domain_1.consentSummary)(changes.consent ?? lead.consent, 'preferredChannel' in changes ? changes.preferredChannel : lead.preferredChannel);
            }
            changes.lastActivityAt = (0, serialize_1.ts)(ctx.now);
            (0, lead_domain_1.writeMatchKeys)(tx, this.store, actor.workspaceId, leadId, lead, { ...lead, ...changes });
            (0, lead_domain_1.writeDuplicateReviews)(tx, ctx, actor.workspaceId, leadId, duplicates.map((d) => ({ id: d.lead.id, matchedOn: d.matchedOn })), actor.origin());
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'field_updated', `Updated ${changedFields.join(', ')}`, { fields: changedFields });
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, actor.workspaceId, leadId, ctx.now);
            return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, changes, actor.origin());
        });
        return this.view(updated, actor, settings);
    }
    async assign(actor, leadId, dto) {
        actor.require('lead.assign');
        if (dto.assigneeId)
            await this.assertEligibleOwner(actor.workspaceId, dto.assigneeId);
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, leadId);
            if (lead.assignedTo)
                actor.authorize('lead.assign', lead);
            else if (!actor.can('queue.view'))
                throw (0, errors_1.notFound)('Lead');
            (0, lead_domain_1.assertWritable)(lead);
            (0, lead_domain_1.assertNotArchived)(lead);
            (0, lead_domain_1.assertRevision)(lead, dto.revision);
            if (dto.assigneeId && actor.scope('lead.assign') === 'team' && !actor.teamMemberIds.includes(dto.assigneeId)) {
                throw (0, errors_1.forbidden)('You can only assign leads within your team.');
            }
            if (dto.assigneeId === lead.assignedTo)
                return lead;
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, leadId);
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
                action: 'lead.assigned', leadId, details: { from: lead.assignedTo, to: dto.assigneeId, reason: dto.reason ?? null },
            });
            return (0, lead_domain_1.writeAssignment)(tx, ctx, lead, dto.assigneeId, pending, actor.activityActor(), actor.origin(), { reason: dto.reason });
        });
        const settings = await this.settings.get(actor.workspaceId);
        // The caller may lose access after handing the lead to someone else.
        return actor.allows('lead.read', updated) ? this.view(updated, actor, settings) : { id: leadId, assignedTo: updated.assignedTo, accessRemoved: true };
    }
    /** Transactional claim from the unassigned queue: exactly one claimer wins. */
    async claim(actor, leadId) {
        actor.require('lead.claim');
        actor.require('queue.view');
        await this.assertEligibleOwner(actor.workspaceId, actor.uid);
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLead)(tx, this.store, actor.workspaceId, leadId);
            if (lead.assignedTo === actor.uid)
                return lead;
            if (lead.assignedTo) {
                if (!actor.allows('lead.read', lead))
                    throw new errors_1.ApiError('CONFLICT', 'This lead has already been claimed.');
                throw new errors_1.ApiError('CONFLICT', 'This lead already has an owner.');
            }
            (0, lead_domain_1.assertWritable)(lead);
            (0, lead_domain_1.assertNotArchived)(lead);
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, leadId);
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.claimed', leadId });
            return (0, lead_domain_1.writeAssignment)(tx, ctx, lead, actor.uid, pending, actor.activityActor(), actor.origin(), { type: 'claimed' });
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    async changeStatus(actor, leadId, dto) {
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.transition', dto.revision);
            (0, lead_domain_1.assertNotArchived)(lead);
            const { skipped } = (0, stages_1.assertTransition)(lead.status, dto.status, actor.allows('lead.transition.skip', lead));
            return this.applyStage(tx, ctx, actor, lead, dto.status, dto, { reason: dto.reason, skipped, type: 'stage_changed' });
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    async reopen(actor, leadId, dto) {
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.transition', dto.revision);
            (0, lead_domain_1.assertNotArchived)(lead);
            if (lead.status !== 'lost')
                throw new errors_1.ApiError('INVALID_TRANSITION', 'Only a lost lead can be reopened.');
            if (!stages_1.REOPEN_TARGETS.includes(dto.status))
                throw new errors_1.ApiError('INVALID_TRANSITION', 'Choose a stage a lead can be reopened into.');
            return this.applyStage(tx, ctx, actor, lead, dto.status, dto, { reason: dto.reason, skipped: false, type: 'reopened' });
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    newFollowUpInput(actor, lead, input) {
        actor.authorize('lead.followup', lead);
        return {
            type: input.type, title: input.title, notes: input.notes ?? null,
            dueAt: (0, serialize_1.parseDate)(input.dueAt, 'followUp.dueAt', errors_1.invalid),
            ownerId: lead.assignedTo ?? actor.uid,
        };
    }
    async applyStage(tx, ctx, actor, lead, to, evidence, options) {
        const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, lead.workspaceId, lead.id);
        const qualification = { ...lead.qualification, ...(evidence.qualification ?? {}) };
        const proposal = evidence.proposal
            ? { summary: evidence.proposal.summary, decisionDate: evidence.proposal.decisionDate ?? null }
            : lead.proposal;
        const negotiation = evidence.negotiation
            ? { objections: evidence.negotiation.objections, decisionDate: evidence.negotiation.decisionDate ?? null, commitment: evidence.negotiation.commitment ?? null }
            : lead.negotiation;
        const followUpInput = evidence.followUp ? this.newFollowUpInput(actor, lead, evidence.followUp) : null;
        (0, stages_1.assertStageRequirements)(to, {
            hasContactAttempt: Boolean(lead.firstResponseAt || evidence.contactAttempt),
            hasNextAction: pending.length > 0 || Boolean(followUpInput),
            noFollowUpReason: evidence.noFollowUpReason,
            qualification,
            proposal,
            negotiation,
            lossReason: evidence.lossReason,
        });
        // ── writes only below ──
        let contactChanges = {};
        if (evidence.contactAttempt) {
            actor.authorize('lead.activity', lead);
            const attempt = evidence.contactAttempt;
            const at = attempt.occurredAt ? (0, serialize_1.parseDate)(attempt.occurredAt, 'contactAttempt.occurredAt', errors_1.invalid) : ctx.now;
            if (at.getTime() > ctx.now.getTime() + 300_000)
                throw (0, errors_1.invalid)('A contact attempt cannot be in the future.');
            contactChanges = (0, lead_domain_1.contactEffects)(lead, { type: attempt.type, direction: 'outbound', outcome: attempt.outcome }, at);
            (0, lead_domain_1.writeActivity)(tx, ctx, lead.workspaceId, lead.id, actor.activityActor(), attempt.type, attempt.summary, { direction: 'outbound', outcome: attempt.outcome ?? null }, at);
        }
        let nextPending = [...pending];
        if (to === 'lost') {
            (0, lead_domain_1.cancelFollowUps)(tx, ctx, pending, 'Lead marked lost', actor.activityActor());
            nextPending = [];
        }
        if (followUpInput && to !== 'lost') {
            nextPending.push((0, lead_domain_1.createFollowUp)(tx, ctx, lead.workspaceId, lead.id, followUpInput, actor.activityActor(), actor.origin()));
        }
        const changes = {
            ...contactChanges,
            status: to,
            stageEnteredAt: (0, serialize_1.ts)(ctx.now),
            stagesEntered: { ...lead.stagesEntered, [to]: lead.stagesEntered[to] ?? (0, serialize_1.ts)(ctx.now) },
            qualification,
            proposal,
            negotiation,
            noFollowUpReason: nextPending.length ? null : evidence.noFollowUpReason ?? null,
            lossReason: to === 'lost' ? evidence.lossReason : null,
            lossNote: to === 'lost' ? evidence.lossNote ?? null : null,
            lastActivityAt: (0, serialize_1.ts)(ctx.now),
            ...(0, lead_domain_1.nextFollowUp)(nextPending),
        };
        // A pending conversion request only makes sense for a Won lead.
        if (options.type === 'reopened')
            changes.conversionState = 'none';
        (0, lead_domain_1.writeActivity)(tx, ctx, lead.workspaceId, lead.id, actor.activityActor(), options.type, options.type === 'reopened' ? `Reopened into ${to}` : `Stage changed from ${lead.status} to ${to}`, {
            from: lead.status, to, reason: options.reason ?? null, skipped: options.skipped,
            lossReason: to === 'lost' ? evidence.lossReason : null,
            lossNote: to === 'lost' ? evidence.lossNote ?? null : null,
            previousLossReason: options.type === 'reopened' ? lead.lossReason : null,
        });
        this.audit.record(tx, lead.workspaceId, actor.activityActor(), {
            action: `lead.${options.type}`, leadId: lead.id,
            details: { from: lead.status, to, reason: options.reason ?? null, skipped: options.skipped },
        });
        (0, enqueue_1.emitEvent)(tx, this.store, lead.workspaceId, {
            type: 'lead.status_changed', leadId: lead.id, origin: actor.origin(),
            before: { status: lead.status }, after: { status: to },
        }, ctx.now);
        if ((0, lead_types_1.isOpenStage)(to))
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, lead.workspaceId, lead.id, ctx.now);
        return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, changes, actor.origin());
    }
    async archive(actor, leadId, dto) {
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.archive', dto.revision);
            if (lead.archived)
                return lead;
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'archived', 'Lead archived', { reason: dto.reason });
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.archived', leadId, details: { reason: dto.reason } });
            // Reminder, SLA and automation jobs re-check "archived" before acting, so pending reminders are void.
            return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                archived: true, archivedAt: (0, serialize_1.ts)(ctx.now), archivedBy: actor.uid, archiveReason: dto.reason,
            }, actor.origin());
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    async restore(actor, leadId, revision) {
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.archive', revision);
            if (!lead.archived)
                return lead;
            const pending = await (0, lead_domain_1.readPendingFollowUps)(tx, this.store, actor.workspaceId, leadId);
            // Reminders are rescheduled under a new version; anything queued before archiving stays void.
            for (const f of pending) {
                if (f.dueAt.toDate() <= ctx.now)
                    continue;
                const next = { ...f, scheduleVersion: f.scheduleVersion + 1 };
                tx.update(this.store.doc(actor.workspaceId, 'leadFollowUps', f.id), { scheduleVersion: next.scheduleVersion, updatedAt: (0, serialize_1.ts)(ctx.now) });
                (0, lead_domain_1.scheduleFollowUpJobs)(tx, ctx, actor.workspaceId, next);
            }
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'restored', 'Lead restored from archive');
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'lead.restored', leadId });
            (0, lead_domain_1.scheduleInactivity)(tx, ctx, actor.workspaceId, leadId, ctx.now);
            return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, {
                archived: false, archivedAt: null, archivedBy: null, archiveReason: null, lastActivityAt: (0, serialize_1.ts)(ctx.now),
                ...(0, lead_domain_1.nextFollowUp)(pending),
            }, actor.origin());
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    async setConsent(actor, leadId, dto) {
        const updated = await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(actor.workspaceId);
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.edit', dto.revision);
            const contactKey = dto.channel === 'email' ? lead.emailKey : lead.phoneKey;
            const suppressionRef = contactKey
                ? this.store.doc(actor.workspaceId, 'leadSuppression', (0, hash_1.stableId)(dto.channel, contactKey))
                : null;
            const suppression = suppressionRef ? await tx.get(suppressionRef) : null;
            if (dto.status !== 'opted_out' && (suppression?.exists || lead.consent[dto.channel].status === 'opted_out')) {
                throw new errors_1.ApiError('SUPPRESSED', 'This contact opted out of this channel. An opt-out cannot be reversed here.');
            }
            const consent = { ...lead.consent, [dto.channel]: { status: dto.status, source: dto.source, updatedAt: (0, serialize_1.ts)(ctx.now) } };
            if (dto.status === 'opted_out') {
                if (suppressionRef && contactKey) {
                    // Only a hash of the contact is retained.
                    tx.set(suppressionRef, {
                        workspaceId: actor.workspaceId, channel: dto.channel, contactHash: (0, hash_1.sha256)(contactKey),
                        reason: 'opt_out', source: dto.source, actorId: actor.uid, at: (0, serialize_1.ts)(ctx.now),
                    });
                }
                (0, enqueue_1.emitEvent)(tx, this.store, actor.workspaceId, {
                    type: 'lead.opted_out', leadId, origin: actor.origin(), after: { channel: dto.channel },
                }, ctx.now);
            }
            (0, lead_domain_1.writeActivity)(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'consent_changed', `${dto.channel} permission set to ${dto.status}`, { channel: dto.channel, status: dto.status, source: dto.source });
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
                action: 'lead.consent_changed', leadId, details: { channel: dto.channel, status: dto.status },
            });
            return (0, lead_domain_1.writeLeadUpdate)(tx, ctx, lead, { consent, consentStatus: (0, lead_domain_1.consentSummary)(consent, lead.preferredChannel) }, actor.origin());
        });
        return this.view(updated, actor, await this.settings.get(actor.workspaceId));
    }
    /** Later touches are appended; the lead keeps its original source and campaign. */
    async addTouch(actor, leadId, dto) {
        await this.assertKnownSource(actor.workspaceId, dto.source);
        const now = this.clock.now();
        const occurredAt = dto.occurredAt ? (0, serialize_1.parseDate)(dto.occurredAt, 'occurredAt', errors_1.invalid) : now;
        if (occurredAt.getTime() > now.getTime() + 300_000)
            throw (0, errors_1.invalid)('A touch cannot be in the future.');
        await this.store.db.runTransaction(async (tx) => {
            const lead = await (0, lead_domain_1.readLeadForWrite)(tx, this.store, actor, leadId, 'lead.edit');
            tx.set(this.store.col(actor.workspaceId, 'leadTouches').doc(), {
                workspaceId: actor.workspaceId, leadId: lead.id, source: dto.source, sourceDetail: dto.sourceDetail ?? null,
                campaignId: dto.campaignId ?? null, utm: {}, occurredAt: (0, serialize_1.ts)(occurredAt), createdAt: (0, serialize_1.ts)(now),
            });
        });
        return this.touches(actor, leadId);
    }
    async touches(actor, leadId) {
        await this.load(actor, leadId);
        const snap = await this.store.col(actor.workspaceId, 'leadTouches').where('leadId', '==', leadId).orderBy('occurredAt', 'asc').limit(200).get();
        return { items: snap.docs.map((d) => ({ id: d.id, ...(0, serialize_1.serialize)(d.data()) })) };
    }
};
exports.LeadsService = LeadsService;
exports.LeadsService = LeadsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store,
        settings_service_1.SettingsService,
        membership_service_1.MembershipService,
        audit_service_1.AuditService,
        clock_1.Clock])
], LeadsService);
//# sourceMappingURL=leads.service.js.map