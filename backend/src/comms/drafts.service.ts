import { Inject, Injectable } from '@nestjs/common'
import { Transaction } from 'firebase-admin/firestore'
import { AI_PROVIDER, AiProvider } from '../ai/ai.provider'
import { object, text, untrusted, UNTRUSTED_RULE } from '../ai/ai-validation'
import { ResearchService } from '../ai/research.service'
import { AuditService } from '../audit/audit.service'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { canonicalJson, sha256, stableId } from '../common/hash'
import { describeError, log } from '../common/logger'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { enqueueJob } from '../jobs/enqueue'
import {
  assertNotArchived, contactEffects, DomainContext, readLead, readLeadForWrite, writeActivity, writeLeadUpdate,
} from '../leads/lead-domain'
import { Lead } from '../leads/lead.types'
import { LeadsService } from '../leads/leads.service'
import { writeNotification } from '../notifications/notify'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import type { LeadSettings } from '../settings/settings.types'
import { CHANNEL_ADAPTERS, ChannelAdapters, DeliveryRejectedError } from './channel.adapter'
import type { ApproveDraftDto, CreateDraftDto, ReconcileDto, UpdateDraftDto } from './comms.dto'
import { UnsubscribeTokens } from './unsubscribe-tokens'

export type MessageChannel = 'email' | 'whatsapp'

export interface Draft {
  workspaceId: string
  leadId: string
  channel: MessageChannel
  subject: string | null
  body: string
  templateName: string | null
  version: number
  history: { version: number; subject: string | null; body: string; templateName: string | null; editedBy: string; editedAt: string }[]
  generatedBy: { type: 'human' } | { type: 'ai'; model: string }
  status: 'draft' | 'approved' | 'queued' | 'sent'
  approval: { approvedBy: string; approvedAt: string; version: number; recipient: string; channel: MessageChannel; contentHash: string } | null
  createdBy: string
  createdAt: FirebaseFirestore.Timestamp
  updatedAt: FirebaseFirestore.Timestamp
}

/** Trailing whitespace is not a material edit; anything else is. */
export const contentHash = (d: Pick<Draft, 'channel' | 'subject' | 'body' | 'templateName'>) =>
  sha256(canonicalJson([d.channel, d.subject?.trim() ?? null, d.body.trim(), d.templateName]))

export const recipientFor = (lead: Lead, channel: MessageChannel) => (channel === 'email' ? lead.emailKey : lead.phoneKey)

export interface SendCheck {
  lead: Lead
  draft: Draft
  settings: LeadSettings
  providerConfigured: boolean
  suppressed: boolean
}

/** Every reason this draft may not be sent right now. Evaluated at approval of the send and again at delivery. */
export function sendBlockers({ lead, draft, settings, providerConfigured, suppressed }: SendCheck): { code: 'FEATURE_DISABLED' | 'PROVIDER_UNAVAILABLE' | 'APPROVAL_REQUIRED' | 'SUPPRESSED' | 'CONSENT_REQUIRED' | 'CONFLICT'; message: string }[] {
  const out: ReturnType<typeof sendBlockers> = []
  const add = (code: (typeof out)[number]['code'], message: string) => out.push({ code, message })
  if (!settings.channels[draft.channel].enabled) add('FEATURE_DISABLED', `${draft.channel} sending is turned off for this workspace.`)
  if (!providerConfigured) add('PROVIDER_UNAVAILABLE', `No ${draft.channel} provider is configured on the server.`)
  const recipient = recipientFor(lead, draft.channel)
  const approval = draft.approval
  if (!approval || approval.version !== draft.version || approval.channel !== draft.channel || approval.contentHash !== contentHash(draft)) {
    add('APPROVAL_REQUIRED', 'This version of the draft has not been approved.')
  } else if (approval.recipient !== recipient) {
    add('APPROVAL_REQUIRED', 'The recipient changed after approval. Approve again.')
  }
  if (suppressed || lead.consent[draft.channel].status === 'opted_out') add('SUPPRESSED', 'This contact opted out of this channel.')
  else if ((draft.channel === 'whatsapp' || settings.channels.email.requireOptIn) && lead.consent[draft.channel].status !== 'granted') {
    add('CONSENT_REQUIRED', 'Record the contact\'s permission for this channel first.')
  }
  if (draft.channel === 'whatsapp' && !settings.channels.whatsapp.approvedTemplates.some((t) => t.name === draft.templateName && t.body.trim() === draft.body.trim())) {
    add('CONFLICT', 'WhatsApp messages must match an approved template.')
  }
  if (lead.archived || lead.mergedIntoId) add('CONFLICT', 'The lead is archived or merged.')
  return out
}

@Injectable()
export class DraftsService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly research: ResearchService,
    private readonly audit: AuditService,
    private readonly tokens: UnsubscribeTokens,
    private readonly clock: Clock,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
  ) {}

  private draftRef(workspaceId: string, id: string) {
    return this.store.doc<Draft>(workspaceId, 'leadDrafts', id)
  }

  private async ctx(workspaceId: string): Promise<DomainContext> {
    return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() }
  }

  providerStatus() {
    return Object.fromEntries(Object.entries(this.adapters).map(([k, a]) => [k, { configured: a.configured, name: a.name }]))
  }

  private suppressionRef(workspaceId: string, channel: string, key: string) {
    return this.store.doc(workspaceId, 'leadSuppression', stableId(channel, key))
  }

  async list(actor: Actor, leadId: string) {
    const lead = await this.leads.load(actor, leadId)
    const [drafts, deliveries, settings] = await Promise.all([
      this.store.col<Draft>(actor.workspaceId, 'leadDrafts').where('leadId', '==', leadId).limit(100).get(),
      this.store.col(actor.workspaceId, 'leadDeliveries').where('leadId', '==', leadId).limit(100).get(),
      this.settings.get(actor.workspaceId),
    ])
    const items = await Promise.all(drafts.docs.map(async (d) => {
      const draft = d.data()
      const recipient = recipientFor(lead, draft.channel)
      const suppressed = recipient ? (await this.suppressionRef(actor.workspaceId, draft.channel, recipient).get()).exists : false
      return serialize<any>({
        id: d.id, ...draft, recipient,
        blockers: sendBlockers({ lead, draft, settings, providerConfigured: this.adapters[draft.channel].configured, suppressed }),
      })
    }))
    return {
      providers: this.providerStatus(),
      items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      deliveries: deliveries.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })),
    }
  }

  async create(actor: Actor, leadId: string, dto: CreateDraftDto, generatedBy: Draft['generatedBy'] = { type: 'human' }) {
    if (dto.channel === 'email' && !dto.subject?.trim()) throw invalid('An email needs a subject.', { subject: 'Required.' })
    const ref = this.store.col<Draft>(actor.workspaceId, 'leadDrafts').doc()
    await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.ctx(actor.workspaceId)
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'draft.create')
      assertNotArchived(lead)
      tx.create(ref, {
        workspaceId: actor.workspaceId, leadId, channel: dto.channel, subject: dto.subject ?? null, body: dto.body,
        templateName: dto.templateName ?? null, version: 1, history: [], generatedBy, status: 'draft', approval: null,
        createdBy: actor.uid, createdAt: ts(ctx.now), updatedAt: ts(ctx.now),
      })
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'draft_created', `${dto.channel} draft created`, { draftId: ref.id, generatedBy: generatedBy.type })
    })
    return serialize<any>({ id: ref.id, ...(await ref.get()).data() })
  }

  async generate(actor: Actor, leadId: string, input: { channel: MessageChannel; service: string; tone: string; templateName?: string }) {
    const lead = await this.leads.load(actor, leadId)
    actor.authorize('draft.create', lead)
    actor.authorize('research.run', lead)
    const settings = await this.research.assertAvailable(actor.workspaceId)
    if (input.channel === 'whatsapp') {
      const template = settings.channels.whatsapp.approvedTemplates.find((t) => t.name === input.templateName)
      if (!template) throw invalid('Choose an approved WhatsApp template. Free-form WhatsApp drafts are not generated.')
      return this.create(actor, leadId, { channel: 'whatsapp', body: template.body, templateName: template.name })
    }
    const result = await this.ai.structured<{ subject: string; body: string }>({
      system: `You write a short sales email draft that a person will edit and approve. Make no claims, prices or commitments that were not supplied. ${UNTRUSTED_RULE}`,
      prompt: [
        untrusted('lead', JSON.stringify({ name: lead.name, company: lead.company, industry: lead.industry, need: lead.qualification.need ?? null })),
        untrusted('request', JSON.stringify({ service: input.service, tone: input.tone })),
      ].join('\n\n'),
      schema: object({ subject: text, body: text }),
    })
    return this.create(actor, leadId,
      { channel: 'email', subject: String(result.data.subject).slice(0, 200), body: String(result.data.body).slice(0, 8000) },
      { type: 'ai', model: result.model })
  }

  private async readDraft(tx: Transaction, workspaceId: string, draftId: string) {
    const snap = await tx.get(this.draftRef(workspaceId, draftId))
    if (!snap.exists) throw notFound('Draft')
    return { ref: snap.ref, draft: snap.data()! }
  }

  /** A material edit creates a new version and voids approval. */
  async update(actor: Actor, draftId: string, dto: UpdateDraftDto) {
    await this.store.db.runTransaction(async (tx) => {
      const { ref, draft } = await this.readDraft(tx, actor.workspaceId, draftId)
      const lead = await readLead(tx, this.store, actor.workspaceId, draft.leadId)
      actor.authorize('draft.create', lead)
      if (draft.status === 'sent' || draft.status === 'queued') throw new ApiError('CONFLICT', `A ${draft.status} message cannot be edited.`)
      if (dto.version !== draft.version) throw new ApiError('REVISION_CONFLICT', 'The draft changed. Reload it.', { currentVersion: draft.version })
      const next = {
        ...draft,
        subject: dto.subject !== undefined ? dto.subject : draft.subject,
        body: dto.body !== undefined ? dto.body : draft.body,
        templateName: dto.templateName !== undefined ? dto.templateName : draft.templateName,
      }
      if (contentHash(next) === contentHash(draft)) return
      const now = this.clock.now()
      tx.update(ref, {
        subject: next.subject, body: next.body, templateName: next.templateName, version: draft.version + 1,
        status: 'draft', approval: null, updatedAt: ts(now),
        history: [...draft.history, { version: draft.version, subject: draft.subject, body: draft.body, templateName: draft.templateName, editedBy: actor.uid, editedAt: now.toISOString() }].slice(-20),
      })
    })
    const draft = (await this.draftRef(actor.workspaceId, draftId).get()).data()!
    return serialize<any>({ id: draftId, ...draft })
  }

  /** Approval binds the recipient, channel and exact draft version. */
  async approve(actor: Actor, draftId: string, dto: ApproveDraftDto) {
    await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.ctx(actor.workspaceId)
      const { ref, draft } = await this.readDraft(tx, actor.workspaceId, draftId)
      const lead = await readLead(tx, this.store, actor.workspaceId, draft.leadId)
      actor.authorize('draft.approve', lead)
      assertNotArchived(lead)
      if (draft.status === 'sent' || draft.status === 'queued') throw new ApiError('CONFLICT', `This message is already ${draft.status}.`)
      if (dto.version !== draft.version) throw new ApiError('REVISION_CONFLICT', 'The draft changed since you reviewed it.', { currentVersion: draft.version })
      const recipient = recipientFor(lead, draft.channel)
      if (!recipient) throw invalid(`The lead has no valid ${draft.channel === 'email' ? 'email address' : 'phone number'}.`)
      if (dto.recipient !== recipient) throw new ApiError('CONFLICT', 'The recipient does not match the lead\'s current contact.', { currentRecipient: recipient })
      tx.update(ref, {
        status: 'approved', updatedAt: ts(ctx.now),
        approval: { approvedBy: actor.uid, approvedAt: ctx.now.toISOString(), version: draft.version, recipient, channel: draft.channel, contentHash: contentHash(draft) },
      })
      writeActivity(tx, ctx, actor.workspaceId, lead.id, actor.activityActor(), 'draft_approved', `${draft.channel} draft approved`, { draftId, version: draft.version })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'draft.approved', leadId: lead.id, details: { draftId, version: draft.version } })
    })
    return serialize<any>({ id: draftId, ...(await this.draftRef(actor.workspaceId, draftId).get()).data() })
  }

  /** Queues one delivery per draft version and recipient. */
  async send(actor: Actor, draftId: string, version: number) {
    return this.store.db.runTransaction(async (tx) => {
      const ctx = await this.ctx(actor.workspaceId)
      const { ref, draft } = await this.readDraft(tx, actor.workspaceId, draftId)
      const lead = await readLead(tx, this.store, actor.workspaceId, draft.leadId)
      actor.authorize('draft.send', lead)
      if (version !== draft.version) throw new ApiError('REVISION_CONFLICT', 'The draft changed. Review it again.', { currentVersion: draft.version })
      const recipient = recipientFor(lead, draft.channel)
      const deliveryId = stableId(draftId, version, recipient ?? '')
      const deliveryRef = this.store.doc(actor.workspaceId, 'leadDeliveries', deliveryId)
      const existing = await tx.get(deliveryRef)
      if (existing.exists) return { id: deliveryId, status: existing.get('status') as string, duplicate: true }
      const suppression = recipient ? await tx.get(this.suppressionRef(actor.workspaceId, draft.channel, recipient)) : null
      const blockers = sendBlockers({
        lead, draft, settings: ctx.settings, providerConfigured: this.adapters[draft.channel].configured, suppressed: Boolean(suppression?.exists),
      })
      if (blockers.length) throw new ApiError(blockers[0].code, blockers[0].message, { blockers })
      tx.create(deliveryRef, {
        workspaceId: actor.workspaceId, leadId: lead.id, draftId, draftVersion: version, channel: draft.channel, recipient,
        status: 'queued', providerMessageId: null, error: null, attempts: 0, requestedBy: actor.uid, createdAt: ts(ctx.now), updatedAt: ts(ctx.now),
      })
      tx.update(ref, { status: 'queued', updatedAt: ts(ctx.now) })
      enqueueJob(tx, this.store, actor.workspaceId, 'delivery_send', { deliveryId }, { now: ctx.now, id: `send-${deliveryId}` })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), { action: 'message.send_requested', leadId: lead.id, details: { draftId, deliveryId } })
      return { id: deliveryId, status: 'queued', duplicate: false }
    })
  }

  /** Worker step. Consent and approval are rechecked immediately before the provider call. */
  async deliver(workspaceId: string, deliveryId: string): Promise<void> {
    const ref = this.store.doc(workspaceId, 'leadDeliveries', deliveryId)
    const claim = await this.store.db.runTransaction(async (tx) => {
      const settings = await this.settings.getInTx(tx, workspaceId)
      const delivery = await tx.get(ref)
      const now = this.clock.now()
      if (!delivery.exists) return null
      if (delivery.get('status') === 'sending') {
        // A crash happened mid-send: the provider may or may not have the message.
        tx.update(ref, { status: 'uncertain', error: 'Interrupted during sending', updatedAt: ts(now) })
        return null
      }
      if (delivery.get('status') !== 'queued') return null
      const { leadId, draftId, channel } = delivery.data() as { leadId: string; draftId: string; channel: MessageChannel }
      const lead = await readLead(tx, this.store, workspaceId, leadId)
      const { ref: draftRef, draft } = await this.readDraft(tx, workspaceId, draftId)
      const recipient = delivery.get('recipient') as string
      const suppression = await tx.get(this.suppressionRef(workspaceId, channel, recipient))
      const blockers = sendBlockers({ lead, draft, settings, providerConfigured: this.adapters[channel].configured, suppressed: suppression.exists })
      if (blockers.length || draft.version !== delivery.get('draftVersion') || recipient !== recipientFor(lead, channel)) {
        const suppressed = blockers.some((b) => b.code === 'SUPPRESSED')
        tx.update(ref, { status: suppressed ? 'suppressed' : 'cancelled', error: blockers[0]?.message ?? 'The draft or recipient changed.', updatedAt: ts(now) })
        tx.update(draftRef, { status: 'draft', approval: null, updatedAt: ts(now) })
        return null
      }
      tx.update(ref, { status: 'sending', attempts: (delivery.get('attempts') ?? 0) + 1, updatedAt: ts(now) })
      return { lead, draft, draftId, recipient, channel, leadId, settings, requestedBy: delivery.get('requestedBy') as string }
    })
    if (!claim) return

    const { channel, draft, settings } = claim
    const footer = channel === 'email' ? `\n\n—\nUnsubscribe: ${this.tokens.url(workspaceId, claim.leadId, channel)}` : ''
    try {
      const result = await this.adapters[channel].send({
        idempotencyKey: deliveryId,
        to: claim.recipient,
        from: { name: settings.channels.email.senderName, address: settings.channels.email.senderAddress },
        subject: draft.subject,
        body: draft.body + footer,
        templateName: draft.templateName,
      })
      await this.markSent(workspaceId, deliveryId, result.providerMessageId)
    } catch (error) {
      const rejected = error instanceof DeliveryRejectedError
      log('warn', 'delivery_not_confirmed', { deliveryId, rejected, error: describeError(error) })
      const now = this.clock.now()
      const batch = this.store.db.batch()
      batch.update(ref, { status: rejected ? 'failed' : 'uncertain', error: describeError(error), updatedAt: ts(now) })
      batch.update(this.draftRef(workspaceId, claim.draftId), { status: rejected ? 'approved' : 'queued', updatedAt: ts(now) })
      writeNotification(batch, this.store, workspaceId, claim.requestedBy, {
        kind: 'delivery_problem', title: rejected ? 'Message not sent' : 'Message delivery unconfirmed',
        body: rejected ? 'The provider rejected it.' : 'Reconcile it before sending again.', leadId: claim.leadId,
      }, `delivery:${deliveryId}:${rejected}`, now)
      await batch.commit()
    }
  }

  private async markSent(workspaceId: string, deliveryId: string, providerMessageId: string | null) {
    const ref = this.store.doc(workspaceId, 'leadDeliveries', deliveryId)
    await this.store.db.runTransaction(async (tx) => {
      const ctx = await this.ctx(workspaceId)
      const delivery = await tx.get(ref)
      if (!delivery.exists || ['sent', 'delivered'].includes(delivery.get('status'))) return
      const lead = await readLead(tx, this.store, workspaceId, delivery.get('leadId'))
      tx.update(ref, { status: 'sent', providerMessageId, error: null, sentAt: ts(ctx.now), updatedAt: ts(ctx.now) })
      tx.update(this.draftRef(workspaceId, delivery.get('draftId')), { status: 'sent', updatedAt: ts(ctx.now) })
      writeActivity(tx, ctx, workspaceId, lead.id, { type: 'system', id: null, name: 'Delivery' }, 'message_sent',
        `${delivery.get('channel')} message sent`, { deliveryId }, ctx.now, `sent-${deliveryId}`)
      writeLeadUpdate(tx, ctx, lead, {
        ...contactEffects(lead, { type: delivery.get('channel'), direction: 'outbound' }, ctx.now), lastActivityAt: ts(ctx.now),
      }, { kind: 'system', actorId: null, depth: 0, ruleChain: [] })
    })
  }

  /** An unconfirmed send is only retried once it is known not to have been sent. */
  async reconcile(actor: Actor, deliveryId: string, dto: ReconcileDto) {
    const ref = this.store.doc(actor.workspaceId, 'leadDeliveries', deliveryId)
    const snap = await ref.get()
    if (!snap.exists) throw notFound('Delivery')
    const lead = await this.leads.load(actor, snap.get('leadId'))
    actor.authorize('draft.send', lead)
    if (!['uncertain', 'sending'].includes(snap.get('status'))) throw new ApiError('CONFLICT', 'Only an unconfirmed delivery can be reconciled.')
    const adapter = this.adapters[snap.get('channel') as MessageChannel]
    let sent: boolean
    let providerMessageId: string | null = null
    if (adapter.lookup) {
      const result = await adapter.lookup(deliveryId)
      sent = result.sent
      providerMessageId = result.providerMessageId ?? null
    } else {
      if (!dto.outcome) throw invalid('Check the provider\'s records, then state whether it was sent.', { outcome: 'Required.' })
      sent = dto.outcome === 'confirmed_sent'
    }
    await this.audit.recordNow(actor.workspaceId, actor.activityActor(), { action: 'message.reconciled', leadId: lead.id, details: { deliveryId, sent } })
    if (sent) await this.markSent(actor.workspaceId, deliveryId, providerMessageId)
    else {
      const now = this.clock.now()
      const batch = this.store.db.batch()
      batch.update(ref, { status: 'queued', error: null, updatedAt: ts(now) })
      enqueueJob(batch, this.store, actor.workspaceId, 'delivery_send', { deliveryId }, { now, id: `send-${deliveryId}` })
      await batch.commit()
    }
    return serialize<any>({ id: deliveryId, ...(await ref.get()).data() })
  }
}
