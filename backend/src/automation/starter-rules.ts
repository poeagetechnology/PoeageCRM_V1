import type { AutomationRule } from './rule.types'

type Starter = Pick<AutomationRule, 'name' | 'description' | 'trigger' | 'conditions' | 'actions' | 'limits'> & { starterKey: string }

const NO_LIMIT = { maxRunsPerLead: null, cooldownMinutes: null }

/** The seven starter automations. They install disabled so an admin reviews each one. */
export const STARTER_RULES: Starter[] = [
  {
    starterKey: 'website_enquiry', name: 'New web enquiry', trigger: 'lead.created',
    description: 'Route the enquiry or keep it in the queue, create the first-response follow-up and notify the owner.',
    conditions: [{ field: 'source', op: 'eq', value: 'website' }],
    actions: [
      { type: 'assign_owner' },
      { type: 'create_follow_up', params: { followUpType: 'first_response', title: 'Respond to website enquiry', dueInBusinessMinutes: 120 } },
      { type: 'notify', params: { target: 'owner', message: 'New website enquiry' } },
    ],
    limits: { maxRunsPerLead: 1, cooldownMinutes: null },
  },
  {
    starterKey: 'high_priority', name: 'High-priority lead', trigger: 'lead.score_threshold_crossed',
    description: 'When the score crosses the threshold: raise priority, notify the team lead and create a call task.',
    conditions: [],
    actions: [
      { type: 'set_priority', params: { priority: 'high' } },
      { type: 'notify', params: { target: 'team_lead', message: 'High-priority lead' } },
      { type: 'create_follow_up', params: { followUpType: 'call', title: 'Call high-priority lead', dueInBusinessMinutes: 60 } },
    ],
    limits: NO_LIMIT,
  },
  {
    starterKey: 'no_first_response', name: 'No first response', trigger: 'lead.sla_expired',
    description: 'When the business-hour SLA expires without a contact attempt: log the breach, notify the owner and escalate.',
    conditions: [],
    actions: [
      { type: 'record_sla_breach' },
      { type: 'notify', params: { target: 'owner', message: 'First response is overdue' } },
      { type: 'notify', params: { target: 'team_lead', message: 'First-response SLA breached' } },
    ],
    limits: { maxRunsPerLead: 1, cooldownMinutes: null },
  },
  {
    starterKey: 'proposal_follow_up', name: 'Proposal follow-up', trigger: 'lead.follow_up_due',
    description: 'When a follow-up falls due on a lead at Proposal: create a review task and notify the owner.',
    conditions: [{ field: 'status', op: 'eq', value: 'proposal' }],
    actions: [
      { type: 'create_follow_up', params: { followUpType: 'proposal', title: 'Follow up on the proposal', dueInBusinessMinutes: 480 } },
      { type: 'notify', params: { target: 'owner', message: 'Proposal follow-up is due' } },
    ],
    limits: NO_LIMIT,
  },
  {
    starterKey: 'stale_lead', name: 'Stale lead', trigger: 'lead.inactive',
    description: 'After the inactivity period: create an internal review task suggesting nurture or close. Never messages the customer.',
    conditions: [],
    actions: [
      { type: 'create_follow_up', params: { followUpType: 'review', title: 'Review stale lead: nurture or close?', dueInBusinessMinutes: 480 } },
      { type: 'notify', params: { target: 'owner', message: 'Lead has gone quiet: consider nurture or close' } },
    ],
    limits: NO_LIMIT,
  },
  {
    starterKey: 'won_lead', name: 'Won lead', trigger: 'lead.status_changed',
    description: 'Convert when the person who recorded Won may convert; otherwise raise a conversion request. Onboarding follows settings.',
    conditions: [{ field: 'status', op: 'eq', value: 'won' }],
    actions: [{ type: 'convert_or_request' }],
    limits: NO_LIMIT,
  },
  {
    starterKey: 'possible_duplicate', name: 'Possible duplicate', trigger: 'lead.duplicate_detected',
    description: 'Notify reviewers about the flagged candidate. Records are never merged automatically.',
    conditions: [],
    actions: [{ type: 'notify', params: { target: 'reviewers', message: 'Possible duplicate needs review' } }],
    limits: NO_LIMIT,
  },
]
