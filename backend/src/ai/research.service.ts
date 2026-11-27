import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../audit/audit.service'
import { localDay } from '../common/calendar'
import { Clock } from '../common/clock'
import { ApiError, invalid, notFound } from '../common/errors'
import { serialize, ts } from '../common/serialize'
import { Store } from '../data/store'
import { ReportsService } from '../insights/reports.service'
import {
  assertNotArchived, derivedKeys, DomainContext, readLeadForWrite, writeActivity, writeLeadUpdate, writeMatchKeys,
} from '../leads/lead-domain'
import { Lead, LeadRecord, STAGES } from '../leads/lead.types'
import { LeadsService } from '../leads/leads.service'
import type { Actor } from '../policy/actor'
import { SettingsService } from '../settings/settings.service'
import {
  checkFact, ENRICHABLE_FIELDS, EnrichableField, factSchema, list, object, oneOf, RawFact, strings, text, untrusted, UNTRUSTED_RULE,
} from './ai-validation'
import { AI_PROVIDER, AiProvider, Evidence } from './ai.provider'
import type { ReviewFieldDto } from './ai.dto'

export interface SuggestionField {
  field: EnrichableField
  value: string | null
  status: 'found' | 'not_found' | 'conflicting'
  confidence: 'low' | 'medium' | 'high' | null
  sourceIds: string[]
  sourceUrls: string[]
  retrievedAt: string
  /** The lead's value when suggested; a later difference marks the suggestion stale. */
  baseValue: string | null
  decision: 'accept' | 'edit' | 'reject' | null
  finalValue: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  reportedInaccurate: boolean
}

const PUBLIC_HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/

export function researchDomain(website: string | null): string | null {
  if (!website) return null
  try {
    const url = new URL(website.includes('://') ? website : `https://${website}`)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    return PUBLIC_HOST.test(host) && !/\.(local|internal|localhost|test|invalid)$/.test(host) ? host : null
  } catch {
    return null
  }
}

@Injectable()
export class ResearchService {
  constructor(
    private readonly store: Store,
    private readonly settings: SettingsService,
    private readonly leads: LeadsService,
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  /** Workspace switch, provider availability and a per-day quota. */
  async assertAvailable(workspaceId: string) {
    const settings = await this.settings.get(workspaceId)
    if (!settings.ai.enabled) throw new ApiError('FEATURE_DISABLED', 'AI assistance is turned off for this workspace.')
    if (!this.provider.configured) throw new ApiError('PROVIDER_UNAVAILABLE', 'No AI provider is configured on the server.')
    const day = localDay(this.clock.now(), settings.calendar.timezone)
    const ref = this.store.doc(workspaceId, 'leadCounters', `ai-${day}`)
    await this.store.db.runTransaction(async (tx) => {
      const used = (await tx.get(ref)).get('count') ?? 0
      if (used >= settings.ai.dailyRequestLimit) throw new ApiError('RATE_LIMITED', 'The workspace has used today\'s AI requests.')
      tx.set(ref, { workspaceId, count: used + 1 })
    })
    return settings
  }

  providerStatus() {
    return { configured: this.provider.configured, name: this.provider.name, model: this.provider.configured ? this.provider.model : null }
  }

  private async save(actor: Actor, lead: LeadRecord, kind: string, body: Record<string, unknown>) {
    const ref = this.store.col(actor.workspaceId, 'leadResearch').doc()
    const now = this.clock.now()
    const record = {
      workspaceId: actor.workspaceId, leadId: lead.id, kind, provider: this.provider.name,
      createdBy: actor.uid, createdAt: ts(now), fields: [], sources: [], ...body,
    }
    const settings = await this.settings.get(actor.workspaceId)
    const batch = this.store.db.batch()
    batch.set(ref, record)
    writeActivity(batch, { store: this.store, settings, now }, actor.workspaceId, lead.id, actor.activityActor(),
      'research_requested', `AI ${kind.replace(/_/g, ' ')} generated for review`, { researchId: ref.id, status: body.status ?? 'ready' })
    await batch.commit()
    return serialize<any>({ id: ref.id, ...record })
  }

  private async lead(actor: Actor, leadId: string) {
    const lead = await this.leads.load(actor, leadId)
    actor.authorize('research.run', lead)
    assertNotArchived(lead)
    return lead
  }

  private profile(lead: Lead) {
    return JSON.stringify({
      company: lead.company, website: lead.website, industry: lead.industry, region: lead.region,
      serviceInterest: lead.serviceInterest, contactRole: lead.contactRole, stage: lead.status,
    })
  }

  /** Company research and profile enrichment: sourced suggestions that a person reviews. */
  async research(actor: Actor, leadId: string, userContext?: string) {
    const lead = await this.lead(actor, leadId)
    const settings = await this.assertAvailable(actor.workspaceId)
    const domain = researchDomain(lead.website)
    const domains = [...new Set([...(domain ? [domain] : []), ...settings.ai.approvedResearchDomains])]
    try {
      const evidence: Evidence[] = []
      let notes = ''
      let model = this.provider.model
      if (domains.length) {
        const found = await this.provider.research({
          query: `Research the company described here and cite sources.\n${untrusted('lead_profile', this.profile(lead))}`,
          allowedDomains: domains,
        })
        evidence.push(...found.evidence)
        notes = found.notes
        model = found.model
      }
      if (userContext?.trim()) {
        evidence.push({ id: 'user_context', url: null, title: 'Context supplied by the user', quote: userContext.trim().slice(0, 4000), retrievedAt: this.clock.now().toISOString() })
      }
      if (!evidence.length) {
        return this.save(actor, lead, 'company_research', {
          status: 'not_found', model, summary: null, sector: null, likelyNeeds: [],
          message: 'No approved source or supplied context was available, so nothing can be stated.',
        })
      }
      const extraction = await this.provider.structured<{ summary: RawFact; sector: RawFact; likelyNeeds: unknown; fields: (RawFact & { field: string })[] }>({
        system: `You extract sales research into the given JSON shape. ${UNTRUSTED_RULE} Cite evidence by its id in sourceIds. `
          + 'likelyNeeds are your inferences, not facts.',
        prompt: [
          untrusted('lead_profile', this.profile(lead)),
          untrusted('evidence', JSON.stringify(evidence.map(({ id, url, title, quote }) => ({ id, url, title, quote })))),
          untrusted('search_notes', notes),
          `Return summary, sector, likely needs, and one entry for each of these fields: ${ENRICHABLE_FIELDS.join(', ')}.`,
        ].join('\n\n'),
        schema: object({
          summary: factSchema, sector: factSchema, likelyNeeds: list(text),
          fields: list(object({ field: oneOf(ENRICHABLE_FIELDS), value: text, status: oneOf(['found', 'not_found', 'conflicting']), confidence: oneOf(['low', 'medium', 'high']), sourceIds: list(text) })),
        }),
      })
      const urls = (ids: string[]) => evidence.filter((e) => ids.includes(e.id) && e.url).map((e) => e.url!)
      const retrievedAt = this.clock.now().toISOString()
      const fields: SuggestionField[] = ENRICHABLE_FIELDS.map((field) => {
        const checked = checkFact(extraction.data.fields?.find((f) => f.field === field), evidence)
        return {
          field, ...checked, sourceUrls: urls(checked.sourceIds), retrievedAt, baseValue: lead[field] ?? null,
          decision: null, finalValue: null, reviewedBy: null, reviewedAt: null, reportedInaccurate: false,
        }
      }).filter((f) => f.status !== 'found' || f.value !== f.baseValue)
      const summary = checkFact(extraction.data.summary, evidence)
      const sector = checkFact(extraction.data.sector, evidence)
      const all = [summary, sector, ...fields]
      const status = all.some((f) => f.status === 'conflicting') ? 'conflicting' : all.some((f) => f.status === 'found') ? 'ready' : 'not_found'
      return this.save(actor, lead, 'company_research', {
        status, model: extraction.model,
        summary: { ...summary, sourceUrls: urls(summary.sourceIds) },
        sector: { ...sector, sourceUrls: urls(sector.sourceIds) },
        likelyNeeds: strings(extraction.data.likelyNeeds, 8),
        likelyNeedsLabel: 'Inference, not verified',
        fields,
        sources: evidence.map(({ id, url, title, retrievedAt: at }) => ({ id, url, title, retrievedAt: at })),
      })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PROVIDER_UNAVAILABLE') {
        // A provider failure is recorded as its own state, distinct from "not found".
        await this.save(actor, lead, 'company_research', { status: 'provider_error', model: this.provider.model, message: error.message })
      }
      throw error
    }
  }

  async scoreExplanation(actor: Actor, leadId: string) {
    const lead = await this.leads.load(actor, leadId)
    const base = { breakdown: lead.scoreBreakdown, note: 'The score is calculated by fixed rules. It is not a promise of conversion.' }
    const settings = await this.settings.get(actor.workspaceId)
    if (!settings.ai.enabled || !this.provider.configured || !actor.allows('research.run', lead)) {
      return { ...base, narrative: null, source: 'rules_only' }
    }
    await this.assertAvailable(actor.workspaceId)
    const result = await this.provider.structured<{ narrative: string; informationToGather: unknown }>({
      system: `Explain an existing rule-based lead score in plain language. Do not change or re-estimate it. ${UNTRUSTED_RULE}`,
      prompt: untrusted('score', JSON.stringify(lead.scoreBreakdown)),
      schema: object({ narrative: text, informationToGather: list(text) }),
    })
    return {
      ...base, source: 'ai_suggestion', model: result.model,
      narrative: String(result.data.narrative ?? '').slice(0, 2000), informationToGather: strings(result.data.informationToGather),
    }
  }

  async qualification(actor: Actor, leadId: string, notes: string) {
    const lead = await this.lead(actor, leadId)
    await this.assertAvailable(actor.workspaceId)
    const result = await this.provider.structured<{ suggestedStatus: string; rationale: string; discoveryQuestions: unknown }>({
      system: `You suggest a lead stage and discovery questions. A person decides. ${UNTRUSTED_RULE}`,
      prompt: [untrusted('lead', this.profile(lead)), untrusted('answers', JSON.stringify(lead.qualification)), untrusted('notes', notes)].join('\n\n'),
      schema: object({ suggestedStatus: oneOf(STAGES), rationale: text, discoveryQuestions: list(text) }),
    })
    return this.save(actor, lead, 'qualification', {
      status: 'ready', model: result.model,
      suggestion: {
        suggestedStatus: STAGES.includes(result.data.suggestedStatus as never) ? result.data.suggestedStatus : null,
        rationale: String(result.data.rationale ?? '').slice(0, 2000),
        discoveryQuestions: strings(result.data.discoveryQuestions),
      },
    })
  }

  async meetingSummary(actor: Actor, leadId: string, transcript: string) {
    const lead = await this.lead(actor, leadId)
    await this.assertAvailable(actor.workspaceId)
    const result = await this.provider.structured<Record<string, unknown>>({
      system: `Summarise meeting notes. Report only what the notes contain. ${UNTRUSTED_RULE}`,
      prompt: untrusted('meeting_notes', transcript),
      schema: object({ needs: list(text), objections: list(text), actions: list(text), proposedNextStep: text }),
    })
    return this.save(actor, lead, 'meeting_summary', {
      status: 'ready', model: result.model,
      suggestion: {
        needs: strings(result.data.needs), objections: strings(result.data.objections), actions: strings(result.data.actions),
        proposedNextStep: String(result.data.proposedNextStep ?? '').slice(0, 1000),
      },
    })
  }

  /** Insights must point at metrics that were actually supplied. */
  async pipelineInsights(actor: Actor, from?: string, to?: string) {
    actor.require('reports.read')
    await this.assertAvailable(actor.workspaceId)
    const metrics = await this.reports.metrics(actor, from, to)
    const keys = ['newLeads', 'contactRate', 'qualificationRate', 'stageConversion', 'leadToClient', 'firstResponse', 'followUpCompletion', 'sourceQuality', 'pipelineValue']
    const supplied = Object.fromEntries(keys.map((k) => [k, (metrics as unknown as Record<string, unknown>)[k]]))
    const result = await this.provider.structured<{ insights: { observation: string; question: string; metricKeys: unknown }[] }>({
      system: `Describe patterns in aggregate sales metrics and questions to investigate. Mention small samples. ${UNTRUSTED_RULE}`,
      prompt: untrusted('metrics', JSON.stringify(supplied)),
      schema: object({ insights: list(object({ observation: text, question: text, metricKeys: list(oneOf(keys)) })) }),
    })
    return {
      window: metrics.window, model: result.model, metrics: supplied,
      insights: (result.data.insights ?? []).slice(0, 8)
        .map((i) => ({ observation: String(i.observation).slice(0, 1000), question: String(i.question).slice(0, 500), metricKeys: strings(i.metricKeys).filter((k) => keys.includes(k)) }))
        .filter((i) => i.metricKeys.length),
    }
  }

  async list(actor: Actor, leadId: string) {
    await this.leads.load(actor, leadId)
    const snap = await this.store.col(actor.workspaceId, 'leadResearch').where('leadId', '==', leadId).limit(50).get()
    return {
      provider: this.providerStatus(),
      items: snap.docs.map((d) => serialize<any>({ id: d.id, ...d.data() })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }
  }

  /** Accept, edit or reject one suggested field. The original suggestion is preserved. */
  async review(actor: Actor, leadId: string, researchId: string, dto: ReviewFieldDto) {
    const ref = this.store.doc(actor.workspaceId, 'leadResearch', researchId)
    await this.store.db.runTransaction(async (tx) => {
      const settings = await this.settings.getInTx(tx, actor.workspaceId)
      const ctx: DomainContext = { store: this.store, settings, now: this.clock.now() }
      const research = await tx.get(ref)
      if (!research.exists || research.get('leadId') !== leadId) throw notFound('Research')
      const lead = await readLeadForWrite(tx, this.store, actor, leadId, 'research.review')
      assertNotArchived(lead)
      const fields = [...(research.get('fields') as SuggestionField[])]
      const index = fields.findIndex((f) => f.field === dto.field)
      if (index < 0) throw notFound('Suggestion')
      const suggestion = { ...fields[index] }

      if (dto.reportInaccurate && !dto.decision) {
        suggestion.reportedInaccurate = true
      } else {
        if (!dto.decision) throw invalid('Choose accept, edit or reject.')
        if (suggestion.decision) throw new ApiError('CONFLICT', 'This suggestion was already reviewed.')
        let finalValue: string | null = null
        if (dto.decision === 'accept') {
          if (suggestion.status !== 'found') throw invalid('There is no supported value to accept.')
          finalValue = suggestion.value
        }
        if (dto.decision === 'edit') {
          if (!dto.value?.trim()) throw invalid('Enter the corrected value.', { value: 'Required.' })
          finalValue = dto.value.trim()
        }
        if (dto.decision !== 'reject' && (lead[suggestion.field] ?? null) !== suggestion.baseValue && !dto.confirmStale) {
          throw new ApiError('STALE_SUGGESTION', 'The lead changed after this suggestion was made. Review the current value first.',
            { currentValue: lead[suggestion.field] ?? null, valueWhenSuggested: suggestion.baseValue })
        }
        Object.assign(suggestion, {
          decision: dto.decision, finalValue, reviewedBy: actor.uid, reviewedAt: ctx.now.toISOString(),
          reportedInaccurate: suggestion.reportedInaccurate || Boolean(dto.reportInaccurate),
        })
        if (finalValue !== null) {
          const changes: Partial<Lead> = { [suggestion.field]: finalValue, lastActivityAt: ts(ctx.now) }
          if (suggestion.field === 'company') {
            const keys = derivedKeys({ ...lead, company: finalValue }, settings.defaultCountryCode)
            Object.assign(changes, keys)
            writeMatchKeys(tx, this.store, actor.workspaceId, leadId, lead, { ...lead, ...keys })
          }
          writeLeadUpdate(tx, ctx, lead, changes, actor.origin())
        }
      }
      fields[index] = suggestion
      tx.update(ref, { fields })
      writeActivity(tx, ctx, actor.workspaceId, leadId, actor.activityActor(), 'research_reviewed',
        dto.decision ? `AI suggestion for ${dto.field}: ${dto.decision}` : `AI suggestion for ${dto.field} reported as inaccurate`,
        { researchId, field: dto.field, decision: dto.decision ?? null })
      this.audit.record(tx, actor.workspaceId, actor.activityActor(), {
        action: 'ai.suggestion_reviewed', leadId, details: { researchId, field: dto.field, decision: dto.decision ?? 'reported_inaccurate' },
      })
    })
    return this.list(actor, leadId)
  }
}
