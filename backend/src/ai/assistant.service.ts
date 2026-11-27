import { Inject, Injectable } from '@nestjs/common'
import { DashboardService } from '../insights/dashboard.service'
import type { Actor } from '../policy/actor'
import { untrusted, UNTRUSTED_RULE } from './ai-validation'
import { AI_PROVIDER, AiProvider } from './ai.provider'

/** The existing floating assistant, moved server-side so no provider key reaches the browser. */
@Injectable()
export class AssistantService {
  constructor(private readonly dashboard: DashboardService, @Inject(AI_PROVIDER) private readonly provider: AiProvider) {}

  async chat(actor: Actor, messages: { role: 'user' | 'assistant'; content: string }[]) {
    // Only context this person is authorized to see is added.
    let context = 'No CRM data is available to this user in this conversation.'
    if (actor.can('lead.read')) {
      const summary = await this.dashboard.summary(actor)
      context = untrusted('lead_summary', JSON.stringify({
        scope: summary.scope, openLeads: summary.open, overdueFollowUps: summary.overdue, dueToday: summary.dueToday,
        funnel: summary.funnel.map(({ stage, count }) => ({ stage, count })),
      }))
    }
    const first = messages.findIndex((m) => m.role === 'user')
    const reply = await this.provider.chat({
      system: 'You are an AI assistant for PoeageCRM, a professional agency CRM. You help with projects, clients, invoices, '
        + `employees, attendance, scheduling and leads. Be concise and use bullet points for lists. ${UNTRUSTED_RULE} `
        + `If the data below does not answer a question, say so.\n\n${context}`,
      messages: messages.slice(Math.max(first, 0)),
    })
    return { reply }
  }
}
