import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint, PublicEndpoint, RateLimit } from '../auth/decorators'
import type { Actor } from '../policy/actor'
import {
  ActivatePipelineDto, AttributionQueryDto, BulkPreviewDto, CalibrationDecisionDto, LandingPageDto, PipelineDto,
  PipelineStageDto, ResearchScheduleDto, RollbackDto, SequenceDto, UpdateResearchScheduleDto,
} from './advanced.dto'
import { AdvancedService } from './advanced.service'
import { SequencesService } from './sequences.service'

const FLAG = ['FEATURE_DISABLED', 'NOT_FOUND'] as const

@ApiTags('Advanced')
@Controller()
export class AdvancedController {
  constructor(private readonly advanced: AdvancedService, private readonly sequences: SequencesService) {}

  @Post('bulk/preview') @HttpCode(200)
  @Endpoint({ summary: 'Preview a bulk change and authorize each record', permission: 'lead.bulk', errors: [...FLAG] })
  bulkPreview(@CurrentActor() actor: Actor, @Body() dto: BulkPreviewDto) { return this.advanced.bulkPreview(actor, dto) }

  @Post('bulk/:id/execute') @HttpCode(200)
  @Endpoint({ summary: 'Execute (or resume) a previewed bulk change', permission: 'lead.bulk', errors: [...FLAG] })
  bulkExecute(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.advanced.bulkExecute(actor, id) }

  @Get('bulk/:id')
  @Endpoint({ summary: 'Per-record results including partial failures', permission: 'lead.bulk', errors: ['NOT_FOUND'] })
  bulkStatus(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.advanced.bulkStatus(actor, id) }

  @Get('pipelines')
  @Endpoint({ summary: 'Custom pipelines', permission: 'lead.read' })
  pipelines(@CurrentActor() actor: Actor) { return this.advanced.pipelines(actor) }

  @Post('pipelines')
  @Endpoint({ summary: 'Create a pipeline with a canonical reporting map', permission: 'settings.edit', errors: [...FLAG] })
  createPipeline(@CurrentActor() actor: Actor, @Body() dto: PipelineDto) { return this.advanced.savePipeline(actor, dto) }

  @Put('pipelines/:id')
  @Endpoint({ summary: 'Save a new pipeline version', permission: 'settings.edit', errors: [...FLAG] })
  updatePipeline(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: PipelineDto) { return this.advanced.savePipeline(actor, dto, id) }

  @Post('pipelines/activate') @HttpCode(200)
  @Endpoint({ summary: 'Activate a pipeline, or null for the canonical stages', permission: 'settings.edit', errors: [...FLAG] })
  activate(@CurrentActor() actor: Actor, @Body() dto: ActivatePipelineDto) { return this.advanced.activatePipeline(actor, dto.pipelineId) }

  @Post('leads/:id/pipeline-stage') @HttpCode(200)
  @Endpoint({ summary: 'Set a custom sub-stage within the current canonical stage', permission: 'lead.transition', errors: [...FLAG, 'INVALID_TRANSITION'] })
  pipelineStage(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: PipelineStageDto) {
    return this.advanced.setPipelineStage(actor, id, dto.stageId, dto.revision)
  }

  @Get('leads/:id/fuzzy-matches')
  @Endpoint({ summary: 'Ranked similar companies with match signals', permission: 'lead.duplicate.review', errors: [...FLAG] })
  fuzzy(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.advanced.fuzzyMatches(actor, id) }

  @Post('leads/:id/fuzzy-matches/:otherId/flag') @HttpCode(200)
  @Endpoint({ summary: 'Send a similar record to duplicate review', permission: 'lead.duplicate.review', errors: [...FLAG] })
  flag(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('otherId') otherId: string) { return this.advanced.flagFuzzy(actor, id, otherId) }

  @Get('sequences')
  @Endpoint({ summary: 'Sequences', permission: 'lead.read' })
  listSequences(@CurrentActor() actor: Actor) { return this.sequences.list(actor) }

  @Post('sequences')
  @Endpoint({ summary: 'Create a sequence', permission: 'sequence.manage', errors: [...FLAG] })
  createSequence(@CurrentActor() actor: Actor, @Body() dto: SequenceDto) { return this.sequences.save(actor, dto) }

  @Put('sequences/:id')
  @Endpoint({ summary: 'Save a new sequence version', permission: 'sequence.manage', errors: [...FLAG] })
  updateSequence(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: SequenceDto) { return this.sequences.save(actor, dto, id) }

  @Get('leads/:id/enrollments')
  @Endpoint({ summary: 'Sequence enrollments for a lead', permission: 'lead.read', errors: ['NOT_FOUND'] })
  enrollments(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.sequences.enrollments(actor, id) }

  @Post('leads/:id/sequences/:sequenceId/enroll') @HttpCode(200)
  @Endpoint({ summary: 'Enroll a lead (human decision)', permission: 'sequence.enroll', errors: [...FLAG, 'SUPPRESSED', 'CONFLICT'] })
  enroll(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('sequenceId') sequenceId: string) {
    return this.sequences.enroll(actor, id, sequenceId)
  }

  @Post('enrollments/:id/cancel') @HttpCode(200)
  @Endpoint({ summary: 'Cancel an enrollment', permission: 'sequence.enroll', errors: ['NOT_FOUND'] })
  cancel(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.sequences.cancel(actor, id) }

  @Get('leads/:id/recommendations')
  @Endpoint({ summary: 'Suggested next step, channel and sequences', permission: 'lead.read', errors: [...FLAG] })
  recommendations(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.sequences.recommendations(actor, id) }

  @Get('calibration')
  @Endpoint({ summary: 'Calibration proposals and score history', permission: 'settings.edit' })
  calibrations(@CurrentActor() actor: Actor) { return this.advanced.calibrations(actor) }

  @Post('calibration/analyze') @HttpCode(200)
  @Endpoint({ summary: 'Compare weights with historical outcomes', permission: 'settings.edit', errors: [...FLAG] })
  analyze(@CurrentActor() actor: Actor) { return this.advanced.analyzeCalibration(actor) }

  @Post('calibration/:id/decision') @HttpCode(200)
  @Endpoint({ summary: 'Approve or reject proposed weights', permission: 'settings.edit', errors: [...FLAG, 'STALE_SUGGESTION', 'CONFLICT'] })
  decide(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CalibrationDecisionDto) {
    return this.advanced.decideCalibration(actor, id, dto.decision)
  }

  @Post('scoring/rollback') @HttpCode(200)
  @Endpoint({ summary: 'Restore an earlier score configuration', permission: 'settings.edit', errors: ['NOT_FOUND'] })
  rollback(@CurrentActor() actor: Actor, @Body() dto: RollbackDto) { return this.advanced.rollbackScoring(actor, dto.version) }

  @Get('research-schedules')
  @Endpoint({ summary: 'Scheduled research', permission: 'settings.edit' })
  schedules(@CurrentActor() actor: Actor) { return this.advanced.schedules(actor) }

  @Post('research-schedules')
  @Endpoint({ summary: 'Approve a research scope, cadence and limit', permission: 'settings.edit', errors: [...FLAG] })
  createSchedule(@CurrentActor() actor: Actor, @Body() dto: ResearchScheduleDto) { return this.advanced.createSchedule(actor, dto) }

  @Patch('research-schedules/:id')
  @Endpoint({ summary: 'Pause or resume scheduled research', permission: 'settings.edit', errors: ['NOT_FOUND'] })
  updateSchedule(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateResearchScheduleDto) {
    return this.advanced.updateSchedule(actor, id, dto)
  }

  @Get('research/review-queue')
  @Endpoint({ summary: 'Research awaiting review', permission: 'research.review' })
  reviewQueue(@CurrentActor() actor: Actor) { return this.advanced.reviewQueue(actor) }

  @Get('landing-pages')
  @Endpoint({ summary: 'Landing pages', permission: 'intake.manage' })
  pages(@CurrentActor() actor: Actor) { return this.advanced.landingPages(actor) }

  @Post('landing-pages')
  @Endpoint({ summary: 'Create a draft landing page with its form', permission: 'intake.manage', errors: [...FLAG] })
  createPage(@CurrentActor() actor: Actor, @Body() dto: LandingPageDto) { return this.advanced.createLandingPage(actor, dto) }

  @Put('landing-pages/:id')
  @Endpoint({ summary: 'Edit the draft', permission: 'intake.manage', errors: ['NOT_FOUND'] })
  updatePage(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: LandingPageDto) { return this.advanced.updateLandingPage(actor, id, dto) }

  @Post('landing-pages/:id/publish') @HttpCode(200)
  @Endpoint({ summary: 'Publish the page and enable its form', permission: 'intake.manage', errors: [...FLAG] })
  publish(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.advanced.publishLandingPage(actor, id, true) }

  @Post('landing-pages/:id/disable') @HttpCode(200)
  @Endpoint({ summary: 'Take the page and form offline', permission: 'intake.manage', errors: ['NOT_FOUND'] })
  disable(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.advanced.publishLandingPage(actor, id, false) }

  @Get('public/pages/:publicId') @RateLimit('callbackPerMinute')
  @PublicEndpoint({ summary: 'Published landing-page content', errors: ['NOT_FOUND'] })
  publicPage(@Param('publicId') publicId: string) { return this.advanced.publicPage(publicId) }

  @Get('reports/attribution')
  @Endpoint({ summary: 'Multi-touch attribution reconciled to conversions', permission: 'reports.read', errors: [...FLAG] })
  attribution(@CurrentActor() actor: Actor, @Query() query: AttributionQueryDto) {
    return this.advanced.attribution(actor, query.model, query.from, query.to)
  }
}
