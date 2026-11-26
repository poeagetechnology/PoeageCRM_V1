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
exports.SettingsService = exports.PATCHABLE_SECTIONS = void 0;
exports.validateSettings = validateSettings;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const calendar_1 = require("../common/calendar");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const store_1 = require("../data/store");
const enqueue_1 = require("../jobs/enqueue");
const lead_types_1 = require("../leads/lead.types");
const scoring_1 = require("../leads/scoring");
const permissions_1 = require("../policy/permissions");
const settings_defaults_1 = require("./settings.defaults");
const settings_types_1 = require("./settings.types");
const DOC_ID = 'current';
/** Which sign-off a change invalidates. */
const POLICY_SECTIONS = {
    conversion: 'onboardingDefaults',
    calendar: 'slaCalendar',
    sla: 'slaCalendar',
    retention: 'retention',
};
exports.PATCHABLE_SECTIONS = [
    'stageLabels', 'stageOrder', 'scoring', 'calendar', 'sla', 'defaultCountryCode', 'assignment', 'access',
    'conversion', 'notifications', 'channels', 'ai', 'retention', 'campaignSpend', 'features',
];
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isStringArray = (v) => Array.isArray(v) && v.every((i) => typeof i === 'string');
const intBetween = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
/** Rejects unknown keys and type mismatches against the default shape. */
function assertShape(value, template, path) {
    if (isObject(template)) {
        if (!isObject(value))
            throw (0, errors_1.invalid)(`${path} must be an object.`);
        for (const [key, child] of Object.entries(value)) {
            if (!(key in template))
                throw (0, errors_1.invalid)(`${path}.${key} is not a recognised setting.`);
            assertShape(child, template[key], `${path}.${key}`);
        }
    }
    else if (Array.isArray(template)) {
        if (!Array.isArray(value))
            throw (0, errors_1.invalid)(`${path} must be a list.`);
    }
    else if (template !== null && typeof value !== typeof template) {
        throw (0, errors_1.invalid)(`${path} must be a ${typeof template}.`);
    }
}
function validateSettings(s) {
    const labels = Object.entries(s.stageLabels);
    if (labels.length !== lead_types_1.STAGES.length || labels.some(([k, v]) => !lead_types_1.STAGES.includes(k) || typeof v !== 'string' || !v.trim() || v.length > 40)) {
        throw (0, errors_1.invalid)('Every canonical stage needs a label of 1-40 characters.');
    }
    if (s.stageOrder.length !== lead_types_1.STAGES.length || new Set(s.stageOrder).size !== lead_types_1.STAGES.length || s.stageOrder.some((x) => !lead_types_1.STAGES.includes(x))) {
        throw (0, errors_1.invalid)('Stage order must list every canonical stage exactly once.');
    }
    (0, scoring_1.validateScoringConfig)(s.scoring);
    for (const key of ['industries', 'services', 'regions']) {
        if (!isStringArray(s.scoring.fit?.[key]))
            throw (0, errors_1.invalid)(`Scoring target ${key} must be a list of text values.`);
    }
    if (!isStringArray(s.calendar.holidays) || !Array.isArray(s.calendar.workdays))
        throw (0, errors_1.invalid)('The business calendar is incomplete.');
    const calendarError = (0, calendar_1.validateCalendar)(s.calendar);
    if (calendarError)
        throw (0, errors_1.invalid)(calendarError);
    if (!intBetween(s.sla.firstResponseBusinessMinutes, 5, 100_000))
        throw (0, errors_1.invalid)('The first-response SLA must be at least 5 business minutes.');
    if (!intBetween(s.sla.overdueGraceMinutes, 0, 10_080))
        throw (0, errors_1.invalid)('The overdue grace period must be 0-10080 minutes.');
    if (!intBetween(s.sla.staleAfterDays, 1, 365))
        throw (0, errors_1.invalid)('The stale-lead threshold must be 1-365 days.');
    if (!/^\+\d{1,3}$/.test(s.defaultCountryCode))
        throw (0, errors_1.invalid)('The default country code must look like +91.');
    const a = s.assignment;
    if (!['manual', 'default_owner', 'round_robin', 'capacity'].includes(a.strategy))
        throw (0, errors_1.invalid)('Unknown assignment strategy.');
    if (!isStringArray(a.eligibleOwnerIds))
        throw (0, errors_1.invalid)('Eligible owners must be a list of user IDs.');
    if (!intBetween(a.capacityPerOwner, 1, 10_000))
        throw (0, errors_1.invalid)('Capacity per owner must be 1-10000.');
    if (a.defaultOwnerId !== null && typeof a.defaultOwnerId !== 'string')
        throw (0, errors_1.invalid)('The default owner is invalid.');
    if ((a.strategy === 'round_robin' || a.strategy === 'capacity') && !s.features.advancedAssignment) {
        throw (0, errors_1.invalid)('Enable the advanced assignment feature before choosing round-robin or capacity routing.');
    }
    const access = s.access;
    if (!Array.isArray(access.teams) || access.teams.some((t) => !isObject(t) || typeof t.id !== 'string' || !t.id
        || typeof t.name !== 'string' || !isStringArray(t.leadIds) || !isStringArray(t.memberIds))) {
        throw (0, errors_1.invalid)('Each team needs an id, a name, leadIds and memberIds.');
    }
    if (!isObject(access.grants))
        throw (0, errors_1.invalid)('Permission grants must be keyed by user ID.');
    for (const grants of Object.values(access.grants)) {
        if (!Array.isArray(grants) || grants.some((g) => !permissions_1.PERMISSIONS.includes(g?.permission) || !['own', 'team', 'workspace'].includes(g?.scope))) {
            throw (0, errors_1.invalid)('A permission grant needs a known permission and a scope of own, team or workspace.');
        }
    }
    if (!Array.isArray(access.claimerRoles) || access.claimerRoles.some((r) => !permissions_1.ROLES.includes(r)))
        throw (0, errors_1.invalid)('Unknown claimer role.');
    if (!isStringArray(access.claimerUserIds))
        throw (0, errors_1.invalid)('Claimers must be a list of user IDs.');
    const support = access.supportPolicy;
    if (support.approved && (!support.expiresAt || Number.isNaN(new Date(support.expiresAt).getTime()))) {
        throw (0, errors_1.invalid)('An approved support policy needs an expiry date.');
    }
    if (!['active', 'inactive', 'prospect'].includes(s.conversion.newClientStatus))
        throw (0, errors_1.invalid)('Unknown client status.');
    if (!['lead', 'proposal', 'negotiation', 'onboarded', 'completed'].includes(s.conversion.newClientOnboardingStage)) {
        throw (0, errors_1.invalid)('Unknown onboarding stage.');
    }
    if (!intBetween(s.conversion.onboardingTaskDueDays, 0, 90))
        throw (0, errors_1.invalid)('Onboarding task due days must be 0-90.');
    if (s.channels.email.enabled && !(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.channels.email.senderAddress) && s.channels.email.senderName.trim())) {
        throw (0, errors_1.invalid)('Enabling email needs a verified sender name and address.');
    }
    if (s.channels.whatsapp.approvedTemplates.some((t) => !isObject(t) || typeof t.name !== 'string' || !t.name || typeof t.body !== 'string')) {
        throw (0, errors_1.invalid)('Each WhatsApp template needs a name and body.');
    }
    if (s.channels.whatsapp.enabled && !s.channels.whatsapp.approvedTemplates.length) {
        throw (0, errors_1.invalid)('Enabling WhatsApp needs at least one provider-approved template.');
    }
    if (!isStringArray(s.ai.approvedResearchDomains) || s.ai.approvedResearchDomains.some((d) => !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d))) {
        throw (0, errors_1.invalid)('Research domains must be plain host names such as example.com.');
    }
    if (!intBetween(s.ai.dailyRequestLimit, 1, 10_000))
        throw (0, errors_1.invalid)('The daily AI request limit must be 1-10000.');
    for (const key of ['importRowDays', 'researchDays', 'jobDays', 'deliveryDays']) {
        if (!intBetween(s.retention[key], 1, 3650))
            throw (0, errors_1.invalid)(`Retention ${key} must be 1-3650 days.`);
    }
    if (s.campaignSpend.some((c) => !isObject(c) || !c.campaignId || typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount < 0
        || !/^[A-Z]{3}$/.test(String(c.currency)) || !String(c.sourceNote ?? '').trim())) {
        throw (0, errors_1.invalid)('Campaign spend needs a campaign, a non-negative amount, a 3-letter currency and a note naming the data source.');
    }
    if (Object.keys(s.features).some((f) => !settings_types_1.FEATURE_FLAGS.includes(f)))
        throw (0, errors_1.invalid)('Unknown feature flag.');
}
let SettingsService = class SettingsService {
    store;
    audit;
    clock;
    constructor(store, audit, clock) {
        this.store = store;
        this.audit = audit;
        this.clock = clock;
    }
    ref(workspaceId) {
        return this.store.doc(workspaceId, 'leadSettings', DOC_ID);
    }
    async get(workspaceId) {
        const snap = await this.ref(workspaceId).get();
        return (0, settings_defaults_1.withDefaults)(snap.data());
    }
    async getInTx(tx, workspaceId) {
        const snap = await tx.get(this.ref(workspaceId));
        return (0, settings_defaults_1.withDefaults)(snap.data());
    }
    requireFeature(settings, feature) {
        if (!settings.features[feature])
            throw new errors_1.ApiError('FEATURE_DISABLED', `The ${feature} feature is not enabled for this workspace.`);
    }
    /** What any member with lead access needs to render the screens. */
    publicView(settings) {
        const { stageLabels, stageOrder, activePipeline, scoring, calendar, sla, conversion, features, policyApprovals, channels, ai, assignment, defaultCountryCode } = settings;
        return {
            revision: settings.revision, stageLabels, stageOrder, activePipeline, scoring, calendar, sla, conversion, features,
            policyApprovals, defaultCountryCode,
            assignment: { strategy: assignment.strategy },
            channels: {
                email: { enabled: channels.email.enabled, requireOptIn: channels.email.requireOptIn },
                whatsapp: { enabled: channels.whatsapp.enabled, approvedTemplates: channels.whatsapp.approvedTemplates },
            },
            ai: { enabled: ai.enabled },
        };
    }
    async update(actor, patch, expectedRevision) {
        actor.require('settings.edit');
        const unknownSections = Object.keys(patch).filter((k) => !exports.PATCHABLE_SECTIONS.includes(k));
        if (unknownSections.length)
            throw (0, errors_1.invalid)(`Unknown settings section: ${unknownSections.join(', ')}.`);
        if (!Object.keys(patch).length)
            throw (0, errors_1.invalid)('Nothing to update.');
        const template = (0, settings_defaults_1.defaultSettings)();
        for (const [section, value] of Object.entries(patch)) {
            // Free-form maps and nullable values are validated field-by-field below.
            if (!['access', 'assignment'].includes(section))
                assertShape(value, template[section], section);
            else if (!isObject(value))
                throw (0, errors_1.invalid)(`${section} must be an object.`);
            else
                for (const key of Object.keys(value)) {
                    if (!(key in template[section]))
                        throw (0, errors_1.invalid)(`${section}.${key} is not a recognised setting.`);
                }
        }
        return this.store.db.runTransaction(async (tx) => {
            const current = await this.getInTx(tx, actor.workspaceId);
            if (current.revision !== expectedRevision) {
                throw new errors_1.ApiError('REVISION_CONFLICT', 'Settings were changed by someone else. Reload and try again.', { currentRevision: current.revision });
            }
            const now = this.clock.now();
            const next = { ...current, policyApprovals: { ...current.policyApprovals } };
            for (const [section, value] of Object.entries(patch)) {
                ;
                next[section] = isObject(value) ? { ...current[section], ...value } : value;
                const policy = POLICY_SECTIONS[section];
                if (policy)
                    delete next.policyApprovals[policy];
            }
            if (patch.access) {
                delete next.policyApprovals.teamVisibility;
                delete next.policyApprovals.conversionAuthority;
                delete next.policyApprovals.supportAccess;
            }
            let rescore = false;
            if (patch.scoring) {
                const proposed = next.scoring;
                const changed = JSON.stringify({ ...proposed, version: 0 }) !== JSON.stringify({ ...current.scoring, version: 0 });
                next.scoring = { ...proposed, version: changed ? current.scoring.version + 1 : current.scoring.version };
                if (changed) {
                    next.scoringHistory = [...current.scoringHistory, { ...current.scoring, replacedAt: now.toISOString(), replacedBy: actor.uid }].slice(-20);
                    rescore = true;
                }
            }
            validateSettings(next);
            next.revision = current.revision + 1;
            tx.set(this.ref(actor.workspaceId), next);
            if (rescore)
                (0, enqueue_1.enqueueJob)(tx, this.store, actor.workspaceId, 'rescore', { scoringVersion: next.scoring.version }, { now, id: `rescore-v${next.scoring.version}` });
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
                action: 'settings.updated', details: { sections: Object.keys(patch), revision: next.revision },
            });
            return next;
        });
    }
    async approvePolicy(actor, policy) {
        actor.require('settings.edit');
        if (actor.role !== 'admin')
            throw (0, errors_1.forbidden)('Only a workspace admin can sign off a policy.');
        if (!settings_types_1.POLICY_KEYS.includes(policy))
            throw (0, errors_1.invalid)('Unknown policy.');
        return this.store.db.runTransaction(async (tx) => {
            const current = await this.getInTx(tx, actor.workspaceId);
            const next = {
                ...current,
                revision: current.revision + 1,
                policyApprovals: { ...current.policyApprovals, [policy]: { approvedBy: actor.uid, approvedAt: this.clock.now().toISOString() } },
            };
            tx.set(this.ref(actor.workspaceId), next);
            this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'settings.policy_approved', details: { policy } });
            return next;
        });
    }
    async sources(workspaceId) {
        const snap = await this.store.col(workspaceId, 'leadSources').limit(200).get();
        if (snap.empty) {
            return lead_types_1.SOURCE_TYPES.map((type) => ({ id: type, type, active: true, label: type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }));
        }
        return snap.docs.map((d) => ({ id: d.id, label: d.get('label'), type: d.get('type'), active: d.get('active') !== false }));
    }
    async saveSources(actor, sources) {
        actor.require('settings.edit');
        if (!sources.length || sources.length > 100)
            throw (0, errors_1.invalid)('Provide between 1 and 100 sources.');
        const ids = new Set();
        for (const s of sources) {
            if (!/^[a-z0-9_-]{1,40}$/.test(s.id) || ids.has(s.id))
                throw (0, errors_1.invalid)('Source IDs must be unique, lower-case slugs.');
            if (!s.label?.trim() || s.label.length > 60)
                throw (0, errors_1.invalid)('Each source needs a label of 1-60 characters.');
            if (!lead_types_1.SOURCE_TYPES.includes(s.type))
                throw (0, errors_1.invalid)('Unknown source type.');
            ids.add(s.id);
        }
        const existing = await this.store.col(actor.workspaceId, 'leadSources').limit(500).get();
        const batch = this.store.db.batch();
        const base = existing.empty ? await this.sources(actor.workspaceId) : existing.docs.map((d) => ({ id: d.id, ...d.data() }));
        // Sources in use are deactivated rather than deleted so historical attribution stays readable.
        for (const old of base) {
            if (!ids.has(old.id))
                batch.set(this.store.doc(actor.workspaceId, 'leadSources', old.id), { workspaceId: actor.workspaceId, label: old.label, type: old.type, active: false });
        }
        for (const s of sources) {
            batch.set(this.store.doc(actor.workspaceId, 'leadSources', s.id), { workspaceId: actor.workspaceId, label: s.label.trim(), type: s.type, active: s.active !== false });
        }
        this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'settings.sources_updated', details: { count: sources.length } });
        await batch.commit();
        return this.sources(actor.workspaceId);
    }
};
exports.SettingsService = SettingsService;
exports.SettingsService = SettingsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store, audit_service_1.AuditService, clock_1.Clock])
], SettingsService);
//# sourceMappingURL=settings.service.js.map