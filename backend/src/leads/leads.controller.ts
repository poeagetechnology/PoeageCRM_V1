import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint } from '../auth/decorators'
import { IdempotencyService } from '../common/idempotency.service'
import type { Actor } from '../policy/actor'
import { ConversionService } from './conversion.service'
import { DismissDuplicateDto, DuplicateListDto, MergeDto } from './duplicates.dto'
import { DuplicatesService } from './duplicates.service'
import { EngagementService } from './engagement.service'
import {
  ArchiveLeadDto, AssignLeadDto, ChangeStatusDto, ConsentDto, ConversionDecisionDto, ConversionRequestDto, ConvertLeadDto,
  CreateLeadDto, FollowUpListDto, LeadFilterDto, LogActivityDto, NewFollowUpDto, PageQueryDto, ReopenLeadDto, RevisionDto,
  TouchDto, UpdateFollowUpDto, UpdateLeadDto,
} from './lead.dto'
import { LeadsService } from './leads.service'

const LEAD_SCOPE = 'Limited to leads the caller may see; others return NOT_FOUND.'

@ApiTags('Leads')
@Controller('leads')
export class LeadsController {
  constructor(
    private readonly leads: LeadsService,
    private readonly engagement: EngagementService,
    private readonly conversion: ConversionService,
    private readonly duplicates: DuplicatesService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @Endpoint({
    summary: 'List leads with search, stage, owner, source, priority and due filters',
    permission: 'lead.read', scope: LEAD_SCOPE,
    cursor: 'the chosen sort (updatedAt desc by default; nextFollowUpAt when a due range is used)',
    response: 'search: an email or phone is an exact normalized match; any other text is a case- and accent-insensitive prefix of the full contact name or full company name.',
  })
  list(@CurrentActor() actor: Actor, @Query() query: LeadFilterDto) {
    return this.leads.list(actor, query)
  }

  @Post()
  @Endpoint({
    summary: 'Create a lead', permission: 'lead.create', idempotent: true,
    errors: ['DUPLICATE_REVIEW_REQUIRED', 'IDEMPOTENCY_CONFLICT'],
  })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateLeadDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, 'lead.create', key, dto, () => this.leads.create(actor, dto))
  }

  @Get(':id')
  @Endpoint({ summary: 'Read one lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] })
  get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.leads.get(actor, id)
  }

  @Patch(':id')
  @Endpoint({ summary: 'Update lead fields and record the change', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] })
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateLeadDto) {
    return this.leads.update(actor, id, dto)
  }

  @Post(':id/assign') @HttpCode(200)
  @Endpoint({ summary: 'Assign or reassign the owner', permission: 'lead.assign', scope: 'Team scope may assign only to team members.', errors: ['NOT_FOUND', 'REVISION_CONFLICT'] })
  assign(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: AssignLeadDto) {
    return this.leads.assign(actor, id, dto)
  }

  @Post(':id/claim') @HttpCode(200)
  @Endpoint({ summary: 'Claim an unassigned lead', permission: 'lead.claim', errors: ['NOT_FOUND', 'CONFLICT'] })
  claim(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.leads.claim(actor, id)
  }

  @Post(':id/status') @HttpCode(200)
  @Endpoint({ summary: 'Change stage with transition and evidence validation', permission: 'lead.transition', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] })
  status(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ChangeStatusDto) {
    return this.leads.changeStatus(actor, id, dto)
  }

  @Post(':id/reopen') @HttpCode(200)
  @Endpoint({ summary: 'Reopen a lost lead, keeping its loss history', permission: 'lead.transition', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] })
  reopen(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReopenLeadDto) {
    return this.leads.reopen(actor, id, dto)
  }

  @Post(':id/archive') @HttpCode(200)
  @Endpoint({ summary: 'Archive a lead and void pending reminders', permission: 'lead.archive', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT'] })
  archive(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ArchiveLeadDto) {
    return this.leads.archive(actor, id, dto)
  }

  @Post(':id/restore') @HttpCode(200)
  @Endpoint({ summary: 'Restore an archived lead', permission: 'lead.archive', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] })
  restore(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: RevisionDto) {
    return this.leads.restore(actor, id, dto.revision)
  }

  @Post(':id/consent') @HttpCode(200)
  @Endpoint({ summary: 'Record channel permission or opt-out', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'SUPPRESSED', 'REVISION_CONFLICT'] })
  consent(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ConsentDto) {
    return this.leads.setConsent(actor, id, dto)
  }

  @Get(':id/touches')
  @Endpoint({ summary: 'Ordered attribution touchpoints', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] })
  touches(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.leads.touches(actor, id)
  }

  @Post(':id/touches')
  @Endpoint({ summary: 'Record a later touch (original attribution is kept)', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] })
  addTouch(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: TouchDto) {
    return this.leads.addTouch(actor, id, dto)
  }

  @Get(':id/activities')
  @Endpoint({ summary: 'Activity timeline', permission: 'lead.read', scope: LEAD_SCOPE, cursor: 'occurrence time, newest first', errors: ['NOT_FOUND'] })
  activities(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: PageQueryDto) {
    return this.engagement.listActivities(actor, id, query)
  }

  @Post(':id/activities')
  @Endpoint({ summary: 'Log a call, meeting, email, message, reply or note', permission: 'lead.activity', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] })
  logActivity(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: LogActivityDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `activity:${id}`, key, dto, () => this.engagement.logActivity(actor, id, dto))
  }

  @Get(':id/follow-ups')
  @Endpoint({ summary: 'Follow-ups for a lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] })
  followUps(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.engagement.followUpsForLead(actor, id)
  }

  @Post(':id/follow-ups')
  @Endpoint({ summary: 'Schedule a follow-up', permission: 'lead.followup', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] })
  createFollowUp(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: NewFollowUpDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `follow-up:${id}`, key, dto, () => this.engagement.createFollowUp(actor, id, dto))
  }

  @Get(':id/duplicates')
  @Endpoint({ summary: 'Duplicate candidates for a lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] })
  leadDuplicates(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.duplicates.forLead(actor, id)
  }

  @Post(':id/convert') @HttpCode(200)
  @Endpoint({
    summary: 'Convert a Won lead to a Client (or record Won and convert)', permission: 'lead.convert', scope: LEAD_SCOPE, idempotent: true,
    errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT', 'CONFLICT', 'IDEMPOTENCY_CONFLICT'],
    response: '{leadId, clientId, alreadyConverted, linkedExisting}. A repeat returns the original Client.',
  })
  convert(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ConvertLeadDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `convert:${id}`, key, dto, () => this.conversion.convert(actor, id, dto))
  }

  @Get(':id/convert/candidates')
  @Endpoint({ summary: 'Possible existing Clients and missing Client fields', permission: 'lead.read', scope: 'Requires conversion or conversion-request rights on the lead.', errors: ['NOT_FOUND'] })
  candidates(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.conversion.candidates(actor, id)
  }

  @Post(':id/convert/request') @HttpCode(200)
  @Endpoint({ summary: 'Request conversion approval', permission: 'lead.convert.request', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] })
  requestConversion(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ConversionRequestDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `convert-request:${id}`, key, dto, () => this.conversion.requestConversion(actor, id, dto))
  }

  @Post(':id/convert/decision') @HttpCode(200)
  @Endpoint({ summary: 'Approve or reject a conversion request', permission: 'lead.convert', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] })
  decide(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ConversionDecisionDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `convert-decision:${id}`, key, dto, () => this.conversion.decide(actor, id, dto))
  }
}

@ApiTags('Follow-ups')
@Controller('follow-ups')
export class FollowUpsController {
  constructor(private readonly engagement: EngagementService) {}

  @Get()
  @Endpoint({ summary: 'Follow-ups across visible leads (due filters use the workspace time zone)', permission: 'lead.read', scope: LEAD_SCOPE, cursor: 'due time, soonest first' })
  list(@CurrentActor() actor: Actor, @Query() query: FollowUpListDto) {
    return this.engagement.listFollowUps(actor, query)
  }

  @Patch(':id')
  @Endpoint({ summary: 'Reschedule, complete or cancel a follow-up', permission: 'lead.followup', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'CONFLICT'] })
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateFollowUpDto) {
    return this.engagement.updateFollowUp(actor, id, dto)
  }
}

@ApiTags('Duplicates')
@Controller('duplicates')
export class DuplicatesController {
  constructor(private readonly duplicates: DuplicatesService) {}

  @Get()
  @Endpoint({ summary: 'Duplicate review queue', permission: 'lead.duplicate.review', scope: 'Only pairs where both records are visible.', cursor: 'detection time, newest first' })
  list(@CurrentActor() actor: Actor, @Query() query: DuplicateListDto) {
    return this.duplicates.list(actor, query.status ?? 'pending', query.cursor, query.pageSize)
  }

  @Post(':id/resolve') @HttpCode(200)
  @Endpoint({ summary: 'Dismiss a candidate (the decision persists)', permission: 'lead.duplicate.review', errors: ['NOT_FOUND', 'CONFLICT'] })
  resolve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: DismissDuplicateDto) {
    return this.duplicates.dismiss(actor, id, dto.reason)
  }

  @Post(':id/merge') @HttpCode(200)
  @Endpoint({ summary: 'Reviewed merge into a surviving lead', permission: 'lead.merge', errors: ['NOT_FOUND', 'CONFLICT', 'REVISION_CONFLICT'] })
  merge(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: MergeDto) {
    return this.duplicates.merge(actor, id, dto)
  }
}
