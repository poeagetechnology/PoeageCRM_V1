import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AuditService } from '../audit/audit.service'
import { localDay } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { hmac, newSecret, safeEqual, sha256, stableId } from '../common/hash'
import { describeError, log } from '../common/logger'
import { normalizeEmail, normalizePhone } from '../common/normalize'
import { serialize, ts } from '../common/serialize'
import { safeId, Store } from '../data/store'
import { emitEvent } from '../jobs/enqueue'
import { consentSummary, contactEffects, DomainContext, readLead, writeActivity, writeLeadUpdate } from '../leads/lead-domain'
import type { Actor, ActivityActor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import { MembershipService } from '../workspace/membership.service'
import { CHANNEL_ADAPTERS, ChannelAdapters } from './channel.adapter'
import type { CallbackDto, CreateIntegrationDto } from './comms.dto'
import { UnsubscribeTokens } from './unsubscribe-tokens'

const PROVIDER: ActivityActor = { type: 'provider', id: null, name: 'Messaging provider' }
const SIGNATURE_TOLERANCE_SECONDS = 300
const SYSTEM_ORIGIN = { kind: 'provider' as const, actorId: null, depth: 0, ruleChain: [] }

/** Provider callbacks, unsubscribe links and internal email notices. */
@Injectable()
export class InboundService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly members: MembershipService,
    private readonly audit: AuditService,
    private readonly tokens: UnsubscribeTokens,
    private readonly clock: Clock,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapters,
  ) {}

  async listIntegrations(actor: Actor) {
    actor.require('settings.edit')
    const snap = await this.store.global('leadIntegrations').where('workspaceId', '==', actor.workspaceId).limit(20).get()
    return { items: snap.docs.map((d) => serialize<any>({ id: d.id, channel: d.get('channel'), name: d.get('name'), enabled: d.get('enabled'), createdAt: d.get('createdAt') })) }
  }

  async createIntegration(actor: Actor, dto: CreateIntegrationDto) {
    actor.require('settings.edit')
    const id = randomUUID().replace(/-/g, '')
    const secret = newSecret()
    const batch = this.store.db.batch()
    batch.create(this.store.global('leadIntegrations').doc(id), {
      workspaceId: actor.workspaceId, channel: dto.channel, name: dto.name, secret, enabled: true, createdAt: ts(this.clock.now()),
    })
    this.audit.record(batch, actor.workspaceId, actor.activityActor(), { action: 'integration.created', details: { id, channel: dto.channel } })
    await batch.commit()
    return { id, channel: dto.channel, name: dto.name, signingSecret: secret, callbackPath: `/api/v1/callbacks/${id}` }
  }

  private async context(workspaceId: string): Promise<DomainContext> {
    return { store: this.store, settings: await this.settings.get(workspaceId), now: this.clock.now() }
  }

  /** Records the opt-out against both the contact and every lead that has it. */
  private async optOut(workspaceId: string, channel: 'email' | 'whatsapp', contactKey: string, source: string, leadIds: string[]) {
    await this.store.doc(workspaceId, 'leadSuppression', stableId(channel, contactKey)).set({
      workspaceId, channel, contactHash: sha256(contactKey), reason: 'opt_out', source, actorId: null, at: ts(this.clock.now()),
    })
    for (const leadId of leadIds) {
      await this.store.db.runTransaction(async (tx) => {
        const ctx = await this.context(workspaceId)
        const lead = await readLead(tx, this.store, workspaceId, leadId)
        if (lead.consent[channel].status === 'opted_out') return
        const consent = { ...lead.consent, [channel]: { status: 'opted_out' as const, source, updatedAt: ts(ctx.now) } }
        writeActivity(tx, ctx, workspaceId, leadId, PROVIDER, 'consent_changed', `Contact opted out of ${channel}`, { channel, source })
        emitEvent(tx, this.store, workspaceId, { type: 'lead.opted_out', leadId, origin: SYSTEM_ORIGIN, after: { channel } }, ctx.now)
        writeLeadUpdate(tx, ctx, lead, { consent, consentStatus: consentSummary(consent, lead.preferredChannel) }, SYSTEM_ORIGIN)
      })
    }
  }

  private async leadsWithKey(workspaceId: string, type: 'email' | 'phone', value: string): Promise<string[]> {
    const snap = await this.store.doc(workspaceId, 'leadMatchKeys', stableId(type, value)).get()
    return ((snap.get('leadIds') as string[] | undefined) ?? []).slice(0, 20)
  }

  async callback(integrationId: string, dto: CallbackDto, proof: { timestamp?: string; signature?: string; rawBody?: Buffer }) {
    const integration = await this.store.global('leadIntegrations').doc(safeId(integrationId)).get()
    if (!integration.exists || !integration.get('enabled')) throw notFound('Integration')
    const stamp = Number(proof.timestamp)
    if (!proof.signature || !proof.rawBody || !Number.isFinite(stamp)
      || Math.abs(this.clock.now().getTime() / 1000 - stamp) > SIGNATURE_TOLERANCE_SECONDS
      || !safeEqual(hmac(integration.get('secret'), `${proof.timestamp}.${proof.rawBody.toString('utf8')}`), proof.signature)) {
      throw new ApiError('UNAUTHENTICATED', 'The callback signature is missing, expired or invalid.')
    }
    const workspaceId = integration.get('workspaceId') as string
    const channel = integration.get('channel') as 'email' | 'whatsapp'
    const marker = this.store.doc(workspaceId, 'leadCallbackEvents', stableId(integrationId, dto.eventId))
    const seen = await marker.get()
    if (seen.get('processed') === true) return { accepted: true, duplicate: true }

    if (['delivered', 'bounced', 'failed'].includes(dto.type)) {
      if (!dto.providerMessageId) throw invalid('providerMessageId is required.')
      const found = await this.store.col(workspaceId, 'leadDeliveries').where('providerMessageId', '==', dto.providerMessageId).limit(1).get()
      if (!found.empty && !(found.docs[0].get('status') === 'delivered' && dto.type !== 'bounced')) {
        await found.docs[0].ref.update({ status: dto.type, updatedAt: ts(this.clock.now()) })
      }
    } else {
      const settings = await this.settings.get(workspaceId)
      const key = channel === 'email' ? normalizeEmail(dto.from) : normalizePhone(dto.from, settings.defaultCountryCode)
      if (!key) throw invalid('A valid "from" contact is required.')
      const leadIds = await this.leadsWithKey(workspaceId, channel === 'email' ? 'email' : 'phone', key)
      if (dto.type === 'opt_out') {
        await this.optOut(workspaceId, channel, key, `callback:${integrationId}`, leadIds)
      } else {
        for (const leadId of leadIds) {
          await this.store.db.runTransaction(async (tx) => {
            const ctx = await this.context(workspaceId)
            const activityId = stableId('reply', integrationId, dto.eventId, leadId)
            const existing = await tx.get(this.store.doc(workspaceId, 'leadActivities', activityId))
            if (existing.exists) return
            const lead = await readLead(tx, this.store, workspaceId, leadId)
            if (lead.mergedIntoId) return
            writeActivity(tx, ctx, workspaceId, leadId, PROVIDER, 'reply', 'Customer reply received',
              { channel, direction: 'inbound', details: dto.text?.slice(0, 5000) ?? null }, ctx.now, activityId)
            emitEvent(tx, this.store, workspaceId, { type: 'lead.customer_replied', leadId, origin: SYSTEM_ORIGIN, after: { channel } }, ctx.now)
            writeLeadUpdate(tx, ctx, lead, { ...contactEffects(lead, { type: 'reply' }, ctx.now), lastActivityAt: ts(ctx.now) }, SYSTEM_ORIGIN)
          })
        }
      }
    }
    // Marked only after processing, so a failed attempt can be redelivered; each effect above is repeat-safe.
    await marker.set({ workspaceId, integrationId, type: dto.type, processed: true, at: ts(this.clock.now()) })
    return { accepted: true, duplicate: false }
  }

  describeUnsubscribe(token: string) {
    const parsed = this.tokens.read(token)
    if (!parsed) throw notFound('Unsubscribe link')
    return parsed
  }

  async unsubscribe(token: string) {
    const { workspaceId, leadId, channel } = this.describeUnsubscribe(token)
    const lead = await this.store.doc(workspaceId, 'leads', leadId).get()
    const key = lead.get(channel === 'email' ? 'emailKey' : 'phoneKey') as string | null
    if (key) {
      const ids = await this.leadsWithKey(workspaceId, channel === 'email' ? 'email' : 'phone', key)
      await this.optOut(workspaceId, channel, key, 'unsubscribe_link', [...new Set([leadId, ...ids])])
    }
    return true
  }

  // ─── Internal notices to workspace members ──────────────

  private async emailMember(workspaceId: string, uid: string, subject: string, body: string, idempotencyKey: string) {
    const settings = await this.settings.get(workspaceId)
    if (!this.adapters.email.configured || !settings.channels.email.enabled) return false
    const member = (await this.members.list(workspaceId)).find((m) => m.uid === uid)
    if (!member?.email) return false
    try {
      await this.adapters.email.send({
        idempotencyKey, to: member.email, subject, body, templateName: null,
        from: { name: settings.channels.email.senderName, address: settings.channels.email.senderAddress },
      })
      return true
    } catch (error) {
      // Internal notices are best effort and are not retried, to avoid repeats.
      log('warn', 'internal_email_failed', { error: describeError(error) })
      return false
    }
  }

  async assignmentEmail(workspaceId: string, uid: string, leadId: string, eventId: string) {
    const settings = await this.settings.get(workspaceId)
    if (!settings.notifications.assignmentEmailEnabled) return
    const prefs = await this.store.doc(workspaceId, 'leadUserPrefs', uid).get()
    if (prefs.get('assignmentEmail') !== true) return
    await this.emailMember(workspaceId, uid, 'A lead was assigned to you', `Open it in PoeageCRM: lead ${leadId}`, `assign:${eventId}:${uid}`)
  }

  async dailyDigest(workspaceId: string, uid: string) {
    const settings = await this.settings.get(workspaceId)
    if (!settings.notifications.emailDigestEnabled) return
    const now = this.clock.now()
    const owned = await this.store.col(workspaceId, 'leads').where('assignedTo', '==', uid).where('archived', '==', false).where('isOpen', '==', true).limit(500).get()
    const overdue = owned.docs.filter((d) => d.get('nextFollowUpAt') && d.get('nextFollowUpAt').toDate() < now).length
    await this.emailMember(workspaceId, uid, 'Your daily lead digest',
      `Open leads: ${owned.size}\nOverdue follow-ups: ${overdue}`, `digest:${uid}:${localDay(now, settings.calendar.timezone)}`)
  }
}
