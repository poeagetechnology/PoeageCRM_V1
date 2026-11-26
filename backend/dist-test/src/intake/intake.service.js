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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IntakeService = exports.SIGNATURE_TOLERANCE_SECONDS = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const audit_service_1 = require("../audit/audit.service");
const clock_1 = require("../common/clock");
const errors_1 = require("../common/errors");
const hash_1 = require("../common/hash");
const serialize_1 = require("../common/serialize");
const config_1 = require("../config/config");
const store_1 = require("../data/store");
const leads_service_1 = require("../leads/leads.service");
exports.SIGNATURE_TOLERANCE_SECONDS = 300;
const REPLAY_WINDOW_MS = 86_400_000;
function assertOrigins(origins) {
    for (const origin of origins) {
        let url;
        try {
            url = new URL(origin);
        }
        catch {
            throw (0, errors_1.invalid)(`"${origin}" is not a web origin.`);
        }
        if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) {
            throw (0, errors_1.invalid)(`"${origin}" must be an exact origin such as https://www.example.com.`);
        }
    }
}
let IntakeService = class IntakeService {
    store;
    leads;
    audit;
    clock;
    config;
    constructor(store, leads, audit, clock, config) {
        this.store = store;
        this.leads = leads;
        this.audit = audit;
        this.clock = clock;
        this.config = config;
    }
    // ─── Administration ─────────────────────────────────────
    describe(id, form) {
        const { secret, ...rest } = form;
        void secret;
        return (0, serialize_1.serialize)({ id, ...rest, endpoint: `${this.config.publicApiUrl}/api/v1/intake/forms/${id}` });
    }
    async listForms(actor) {
        actor.require('intake.manage');
        const snap = await this.store.global('leadIntakeForms').where('workspaceId', '==', actor.workspaceId).limit(100).get();
        return { items: snap.docs.map((d) => this.describe(d.id, d.data())) };
    }
    async createForm(actor, dto, landingPageId = null) {
        actor.require('intake.manage');
        await this.leads.assertKnownSource(actor.workspaceId, dto.source);
        assertOrigins(dto.allowedOrigins ?? []);
        if (dto.requireConsent && !dto.consentText?.trim())
            throw (0, errors_1.invalid)('Write the consent text shown to the person.');
        const id = (0, node_crypto_1.randomUUID)().replace(/-/g, '');
        const secret = dto.mode === 'signed' ? (0, hash_1.newSecret)() : null;
        const now = this.clock.now();
        const form = {
            workspaceId: actor.workspaceId,
            name: dto.name,
            mode: dto.mode,
            secret,
            enabled: true,
            source: dto.source,
            sourceDetail: dto.sourceDetail ?? null,
            campaignId: dto.campaignId ?? null,
            allowedOrigins: dto.allowedOrigins ?? [],
            consentText: dto.consentText?.trim() || null,
            requireConsent: dto.requireConsent ?? false,
            landingPageId,
            createdBy: actor.uid,
            createdAt: (0, serialize_1.ts)(now),
            updatedAt: (0, serialize_1.ts)(now),
        };
        const batch = this.store.db.batch();
        batch.create(this.store.global('leadIntakeForms').doc(id), form);
        this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'intake.form_created', details: { formId: id, mode: dto.mode } });
        await batch.commit();
        // The signing secret is shown once.
        return { ...this.describe(id, form), ...(secret ? { signingSecret: secret } : {}) };
    }
    async ownedForm(actor, formId) {
        const ref = this.store.global('leadIntakeForms').doc((0, store_1.safeId)(formId));
        const snap = await ref.get();
        if (!snap.exists || snap.get('workspaceId') !== actor.workspaceId)
            throw (0, errors_1.notFound)('Intake form');
        return { ref, data: snap.data() };
    }
    async updateForm(actor, formId, dto) {
        actor.require('intake.manage');
        const { ref, data } = await this.ownedForm(actor, formId);
        const { rotateSecret, ...changes } = dto;
        if (changes.allowedOrigins)
            assertOrigins(changes.allowedOrigins);
        const update = { ...changes, updatedAt: (0, serialize_1.ts)(this.clock.now()) };
        let secret = null;
        if (rotateSecret) {
            if (data.mode !== 'signed')
                throw (0, errors_1.invalid)('Only signed forms have a signing secret.');
            secret = (0, hash_1.newSecret)();
            update.secret = secret;
        }
        const next = { ...data, ...update };
        if (next.requireConsent && !next.consentText)
            throw (0, errors_1.invalid)('Write the consent text shown to the person.');
        const batch = this.store.db.batch();
        batch.update(ref, update);
        this.audit.record(batch, actor.workspaceId, actor.activityActor(), {
            action: 'intake.form_updated', details: { formId, fields: Object.keys(changes), rotatedSecret: Boolean(rotateSecret) },
        });
        await batch.commit();
        return { ...this.describe(formId, next), ...(secret ? { signingSecret: secret } : {}) };
    }
    // ─── Public submission ──────────────────────────────────
    verify(form, proof) {
        if (form.mode === 'signed') {
            const timestamp = Number(proof.timestamp);
            if (!proof.signature || !proof.rawBody || !Number.isFinite(timestamp)
                || Math.abs(this.clock.now().getTime() / 1000 - timestamp) > exports.SIGNATURE_TOLERANCE_SECONDS
                || !(0, hash_1.safeEqual)((0, hash_1.hmac)(form.secret, `${proof.timestamp}.${proof.rawBody.toString('utf8')}`), proof.signature)) {
                throw new errors_1.ApiError('UNAUTHENTICATED', 'The request signature is missing, expired or invalid.');
            }
            return;
        }
        if (proof.origin && form.allowedOrigins.length
            && !form.allowedOrigins.includes(proof.origin) && !this.config.corsOrigins.includes(proof.origin)) {
            throw (0, errors_1.forbidden)('This website is not allowed to submit this form.');
        }
    }
    async submit(formId, dto, proof) {
        const snap = await this.store.global('leadIntakeForms').doc((0, store_1.safeId)(formId)).get();
        const form = snap.data();
        if (!form || !form.enabled)
            throw (0, errors_1.notFound)('Form');
        this.verify(form, proof);
        // Automated submissions get a normal-looking reply and create nothing.
        if (dto.faxNumber)
            return { received: true };
        if (!dto.email && !dto.phone)
            throw (0, errors_1.invalid)('Provide an email address or a phone number.', { email: 'Email or phone is required.' });
        if (form.requireConsent && !dto.consent?.accepted)
            throw (0, errors_1.invalid)('Consent is required.', { 'consent.accepted': 'Required.' });
        if (['referral', 'partner'].includes(form.source) && !dto.permissionNoticeAcknowledged) {
            throw (0, errors_1.invalid)('Confirm that the contact was told their details would be shared.', { permissionNoticeAcknowledged: 'Required.' });
        }
        const utm = Object.fromEntries(Object.entries(dto.utm ?? {})
            .filter(([k, v]) => /^(utm_)?(source|medium|campaign|term|content)$/.test(k) && typeof v === 'string')
            .map(([k, v]) => [k, String(v).slice(0, 100)]));
        const workspaceId = form.workspaceId;
        const { submissionId, faxNumber: _hp, ...payload } = dto;
        const reference = submissionId ?? (0, hash_1.sha256)((0, hash_1.canonicalJson)(payload));
        const leadId = submissionId
            ? (0, hash_1.stableId)(workspaceId, formId, submissionId)
            : await this.replayLeadId(workspaceId, formId, reference);
        const signals = ['explicit_enquiry'];
        if (dto.requestType === 'demo')
            signals.push('demo_request');
        if (dto.requestType === 'quote')
            signals.push('quote_request');
        const consentChannels = dto.consent?.accepted && form.consentText ? dto.consent.channels ?? ['email'] : [];
        await this.leads.createRecord({
            workspaceId,
            leadId,
            data: {
                name: dto.name, company: dto.company, email: dto.email, phone: dto.phone, website: dto.website,
                industry: dto.industry, contactRole: dto.contactRole, serviceInterest: dto.serviceInterest, region: dto.region,
                notes: dto.message?.trim() || null, source: form.source, sourceDetail: form.sourceDetail,
                campaignId: form.campaignId ?? utm.utm_campaign ?? utm.campaign ?? null, intentSignals: signals,
            },
            ownerId: null,
            createdBy: `public:${formId}`,
            activityActor: { type: 'public', id: formId, name: form.name },
            origin: { kind: 'public', actorId: formId, depth: 0, ruleChain: [] },
            duplicatePolicy: 'flag',
            intake: { formId, submissionId: reference },
            intakeConsent: consentChannels.map((channel) => ({ channel, source: `intake_form:${formId}` })),
            utm,
        });
        return { received: true };
    }
    /** Without a submission ID, an identical payload within 24 hours is treated as redelivery. */
    async replayLeadId(workspaceId, formId, payloadHash) {
        const ref = this.store.doc(workspaceId, 'leadIdempotency', (0, hash_1.stableId)('intake', formId, payloadHash));
        return this.store.db.runTransaction(async (tx) => {
            const now = this.clock.now();
            const snap = await tx.get(ref);
            if (snap.exists && now.getTime() - snap.get('startedAt').toMillis() < REPLAY_WINDOW_MS)
                return snap.get('leadId');
            const leadId = this.store.col(workspaceId, 'leads').doc().id;
            tx.set(ref, { workspaceId, operation: 'intake', leadId, startedAt: (0, serialize_1.ts)(now), expiresAt: (0, serialize_1.ts)(new Date(now.getTime() + REPLAY_WINDOW_MS)) });
            return leadId;
        });
    }
};
exports.IntakeService = IntakeService;
exports.IntakeService = IntakeService = __decorate([
    (0, common_1.Injectable)(),
    __param(4, (0, common_1.Inject)(config_1.APP_CONFIG)),
    __metadata("design:paramtypes", [store_1.Store,
        leads_service_1.LeadsService,
        audit_service_1.AuditService,
        clock_1.Clock, Object])
], IntakeService);
//# sourceMappingURL=intake.service.js.map