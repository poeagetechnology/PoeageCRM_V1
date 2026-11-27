import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, StreamableFile } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { AuditService } from '../audit/audit.service'
import { CurrentActor, Endpoint } from '../auth/decorators'
import { DEFAULT_PAGE_SIZE } from '../common/pagination'
import { LeadFilterDto, PageQueryDto } from '../leads/lead.dto'
import type { Actor } from '../policy/actor'
import { DashboardService } from './dashboard.service'
import { InboxService } from './inbox.service'
import { AuditQueryDto, PreferencesDto, ReportWindowDto, SavedViewDto } from './insights.dto'
import { ReportsService } from './reports.service'

const csv = (text: string) => new StreamableFile(Buffer.from(text, 'utf8'))

/** Registered before LeadsController so "/leads/export" is not read as a lead ID. */
@ApiTags('Exports')
@Controller('leads')
export class LeadExportController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="leads.csv"')
  @Endpoint({ summary: 'Export filtered leads as CSV (audited)', permission: 'lead.export' })
  async export(@CurrentActor() actor: Actor, @Query() query: LeadFilterDto) {
    return csv(await this.dashboard.exportCsv(actor, query))
  }
}

@ApiTags('Insights')
@Controller()
export class InsightsController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly reports: ReportsService,
    private readonly inbox: InboxService,
    private readonly audit: AuditService,
  ) {}

  @Get('lead-dashboard/summary')
  @Endpoint({ summary: 'Pipeline and activity totals within the caller\'s scope', permission: 'lead.read' })
  summary(@CurrentActor() actor: Actor) {
    return this.dashboard.summary(actor)
  }

  @Get('reports/lead-metrics')
  @Endpoint({ summary: 'KPI metrics with counts, denominators and window', permission: 'reports.read' })
  metrics(@CurrentActor() actor: Actor, @Query() query: ReportWindowDto) {
    return this.reports.metrics(actor, query.from, query.to)
  }

  @Get('reports/coaching')
  @Endpoint({ summary: 'Team coaching report', permission: 'reports.coaching' })
  coaching(@CurrentActor() actor: Actor) {
    return this.reports.coaching(actor)
  }

  @Get('reports/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="lead-report.csv"')
  @Endpoint({ summary: 'Export metrics as CSV (audited)', permission: 'lead.export' })
  async reportExport(@CurrentActor() actor: Actor, @Query() query: ReportWindowDto) {
    return csv(await this.reports.exportCsv(actor, query.from, query.to))
  }

  @Get('saved-views')
  @Endpoint({ summary: 'Own and shared saved views', permission: 'lead.read' })
  views(@CurrentActor() actor: Actor) {
    return this.inbox.savedViews(actor)
  }

  @Post('saved-views')
  @Endpoint({ summary: 'Save a list view', permission: 'lead.read' })
  saveView(@CurrentActor() actor: Actor, @Body() dto: SavedViewDto) {
    return this.inbox.saveView(actor, dto)
  }

  @Delete('saved-views/:id')
  @Endpoint({ summary: 'Delete a saved view', permission: 'lead.read', errors: ['NOT_FOUND'] })
  deleteView(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.inbox.deleteView(actor, id)
  }

  @Get('notifications')
  @Endpoint({ summary: 'My notifications', cursor: 'creation time, newest first' })
  notifications(@CurrentActor() actor: Actor, @Query() query: PageQueryDto) {
    return this.inbox.notifications(actor, query.cursor, query.pageSize ?? DEFAULT_PAGE_SIZE)
  }

  @Post('notifications/read-all') @HttpCode(200)
  @Endpoint({ summary: 'Mark all my notifications read' })
  readAll(@CurrentActor() actor: Actor) {
    return this.inbox.markAllRead(actor)
  }

  @Post('notifications/:id/read') @HttpCode(200)
  @Endpoint({ summary: 'Mark a notification read', errors: ['NOT_FOUND'] })
  read(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.inbox.markRead(actor, id)
  }

  @Get('notification-preferences')
  @Endpoint({ summary: 'My email preferences' })
  preferences(@CurrentActor() actor: Actor) {
    return this.inbox.preferences(actor)
  }

  @Patch('notification-preferences')
  @Endpoint({ summary: 'Change my email preferences' })
  savePreferences(@CurrentActor() actor: Actor, @Body() dto: PreferencesDto) {
    return this.inbox.savePreferences(actor, dto)
  }

  @Get('audit')
  @Endpoint({ summary: 'Audit trail', permission: 'audit.read', cursor: 'time, newest first' })
  auditLog(@CurrentActor() actor: Actor, @Query() query: AuditQueryDto) {
    return this.audit.list(actor, { cursor: query.cursor, pageSize: query.pageSize ?? DEFAULT_PAGE_SIZE, leadId: query.leadId })
  }
}
