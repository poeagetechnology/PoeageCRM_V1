import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { ApiError, forbidden, invalid, notFound } from '../common/errors'
import { canonicalJson, hmac, newSecret, safeEqual, sha256, stableId } from '../common/hash'
import { serialize, ts } from '../common/serialize'
import { APP_CONFIG, AppConfig } from '../config/config'
import { safeId, Store } from '../data/store'
import { LeadsService } from '../leads/leads.service'
import { Channel, IntentSignal } from '../leads/lead.types'
import type { Actor } from '../policy/actor'
import { CreateIntakeFormDto, IntakeSubmissionDto, UpdateIntakeFormDto } from './intake.dto'

export const SIGNATURE_TOLERANCE_SECONDS = 300
const REPLAY_WINDOW_MS = 86_400_000

export interface IntakeForm {
  workspaceId: string
  name: string
  mode: 'public' | 'signed'
  secret: string | null
  enabled: boolean
  source: string
  sourceDetail: string | null
  campaignId: string | null
  allowedOrigins: string[]
  consentText: string | null
  requireConsent: boolean
  landingPageId: string | null
}

export interface RequestProof {
  origin?: string
  timestamp?: string
  signature?: string
  rawBody?: Buffer
}

function assertOrigins(origins: string[]) {
  for (const origin of origins) {
    let url: URL
    try {
      url = new URL(origin)
    } catch {
      throw invalid(`"${origin}" is not a web origin.`)
    }
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) {
      throw invalid(`"${origin}" must be an exact origin such as https://www.example.com.`)
    }
  }
}

@Injectable()
export class IntakeService {
  constructor(
    private readonly store: Store,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ─── Administration ─────────────────────────────────────

  private describe(id: string, form: FirebaseFirestore.DocumentData) {
    const { secret, ...rest } = form
    void secret
    return serialize({ id, ...rest, endpoint: `${this.config.publicApiUrl}/api/v1/intake/forms/${id}` })
  }

  async listForms(actor: Actor) {
    actor.require('intake.manage')
    const snap = await this.store.global('leadIntakeForms').where('workspaceId', '==', actor.workspaceId).limit(100).get()
    return { items: snap.docs.map((d) => this.describe(d.id, d.data())) }
  }

  async createForm(actor: Actor, dto: CreateIntakeFormDto, landingPageId: string | null = null) {
    actor.require('intake.manage')
    await this.leads.assertKnownSource(actor.workspaceId, dto.source)
    assertOrigins(dto.allowedOrigins ?? [])
    if (dto.requireConsent && !dto.consentText?.trim()) throw invalid('Write the consent text shown to the person.')
    const id = randomUUID().replace(/-/g, '')
    const secret = dto.mode === 'signed' ? newSecret() : null
    const now = this.clock.now()
    const form: IntakeForm & Record<string, unknown> = {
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
      createdAt: ts(now),
      updatedAt: ts(now),
    }
    const batch = this.store.db.batch()
    batch.create(this.store.global('leadIntakeForms').doc(id), form)
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'intake.form_created', details: { formId: id, mode: dto.mode } })
    await batch.commit()
    // The signing secret is shown once.
    return { ...this.describe(id, form), ...(secret ? { signingSecret: secret } : {}) }
  }

  private async ownedForm(actor: Actor, formId: string) {
    const ref = this.store.global('leadIntakeForms').doc(safeId(formId))
    const snap = await ref.get()
    if (!snap.exists || snap.get('workspaceId') !== actor.workspaceId) throw notFound('Intake form')
    return { ref, data: snap.data() as IntakeForm }
  }

  async updateForm(actor: Actor, formId: string, dto: UpdateIntakeFormDto) {
    actor.require('intake.manage')
    const { ref, data } = await this.ownedForm(actor, formId)
    const { rotateSecret, ...changes } = dto
    if (changes.allowedOrigins) assertOrigins(changes.allowedOrigins)
    const update: Record<string, unknown> = { ...changes, updatedAt: ts(this.clock.now()) }
    let secret: string | null = null
    if (rotateSecret) {
      if (data.mode !== 'signed') throw invalid('Only signed forms have a signing secret.')
      secret = newSecret()
      update.secret = secret
    }
    const next = { ...data, ...update }
    if (next.requireConsent && !next.consentText) throw invalid('Write the consent text shown to the person.')
    const batch = this.store.db.batch()
    batch.update(ref, update)
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), {
      action: 'intake.form_updated', details: { formId, fields: Object.keys(changes), rotatedSecret: Boolean(rotateSecret) },
    })
    await batch.commit()
    return { ...this.describe(formId, next), ...(secret ? { signingSecret: secret } : {}) }
  }

  // ─── Public submission ──────────────────────────────────

  private verify(form: IntakeForm, proof: RequestProof) {
    if (form.mode === 'signed') {
      const timestamp = Number(proof.timestamp)
      if (!proof.signature || !proof.rawBody || !Number.isFinite(timestamp)
        || Math.abs(this.clock.now().getTime() / 1000 - timestamp) > SIGNATURE_TOLERANCE_SECONDS
        || !safeEqual(hmac(form.secret!, `${proof.timestamp}.${proof.rawBody.toString('utf8')}`), proof.signature)) {
        throw new ApiError('UNAUTHENTICATED', 'The request signature is missing, expired or invalid.')
      }
      return
    }
    if (proof.origin && form.allowedOrigins.length
      && !form.allowedOrigins.includes(proof.origin) && !this.config.corsOrigins.includes(proof.origin)) {
      throw forbidden('This website is not allowed to submit this form.')
    }
  }

  async submit(formId: string, dto: IntakeSubmissionDto, proof: RequestProof): Promise<{ received: true }> {
    const snap = await this.store.global('leadIntakeForms').doc(safeId(formId)).get()
    const form = snap.data() as IntakeForm | undefined
    if (!form || !form.enabled) throw notFound('Form')
    this.verify(form, proof)
    // Automated submissions get a normal-looking reply and create nothing.
    if (dto.faxNumber) return { received: true }
    if (!dto.email && !dto.phone) throw invalid('Provide an email address or a phone number.', { email: 'Email or phone is required.' })
    if (form.requireConsent && !dto.consent?.accepted) throw invalid('Consent is required.', { 'consent.accepted': 'Required.' })
    if (['referral', 'partner'].includes(form.source) && !dto.permissionNoticeAcknowledged) {
      throw invalid('Confirm that the contact was told their details would be shared.', { permissionNoticeAcknowledged: 'Required.' })
    }
    const utm = Object.fromEntries(Object.entries(dto.utm ?? {})
      .filter(([k, v]) => /^(utm_)?(source|medium|campaign|term|content)$/.test(k) && typeof v === 'string')
      .map(([k, v]) => [k, String(v).slice(0, 100)]))

    const workspaceId = form.workspaceId
    const { submissionId, faxNumber: _hp, ...payload } = dto
    const reference = submissionId ?? sha256(canonicalJson(payload))
    const leadId = submissionId
      ? stableId(workspaceId, formId, submissionId)
      : await this.replayLeadId(workspaceId, formId, reference)

    const signals: IntentSignal[] = ['explicit_enquiry']
    if (dto.requestType === 'demo') signals.push('demo_request')
    if (dto.requestType === 'quote') signals.push('quote_request')
    const consentChannels: Channel[] = dto.consent?.accepted && form.consentText ? dto.consent.channels ?? ['email'] : []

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
    })
    return { received: true }
  }

  /** Without a submission ID, an identical payload within 24 hours is treated as redelivery. */
  private async replayLeadId(workspaceId: string, formId: string, payloadHash: string): Promise<string> {
    const ref = this.store.doc(workspaceId, 'leadIdempotency', stableId('intake', formId, payloadHash))
    return this.store.db.runTransaction(async (tx) => {
      const now = this.clock.now()
      const snap = await tx.get(ref)
      if (snap.exists && now.getTime() - snap.get('startedAt').toMillis() < REPLAY_WINDOW_MS) return snap.get('leadId') as string
      const leadId = this.store.col(workspaceId, 'leads').doc().id
      tx.set(ref, { workspaceId, operation: 'intake', leadId, startedAt: ts(now), expiresAt: ts(new Date(now.getTime() + REPLAY_WINDOW_MS)) })
      return leadId
    })
  }
}
