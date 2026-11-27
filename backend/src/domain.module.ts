// Business services shared by the API process and the worker process.
import { Module } from '@nestjs/common'
import { AdvancedService } from './advanced/advanced.service'
import { SequencesService } from './advanced/sequences.service'
import { AssistantService } from './ai/assistant.service'
import { ResearchService } from './ai/research.service'
import { AutomationEngine } from './automation/engine'
import { RulesService } from './automation/rules.service'
import { DraftsService } from './comms/drafts.service'
import { InboundService } from './comms/inbound.service'
import { UnsubscribeTokens } from './comms/unsubscribe-tokens'
import { ImportsService } from './imports/imports.service'
import { DashboardService } from './insights/dashboard.service'
import { InboxService } from './insights/inbox.service'
import { ReportsService } from './insights/reports.service'
import { IntakeService } from './intake/intake.service'
import { MaintenanceService } from './jobs/maintenance.service'
import { AssignmentService } from './leads/assignment.service'
import { ConversionService } from './leads/conversion.service'
import { DuplicatesService } from './leads/duplicates.service'
import { EngagementService } from './leads/engagement.service'
import { LeadsService } from './leads/leads.service'

const SERVICES = [
  LeadsService, EngagementService, ConversionService, DuplicatesService, AssignmentService,
  IntakeService, ImportsService, DashboardService, ReportsService, InboxService,
  AutomationEngine, RulesService, ResearchService, AssistantService, DraftsService, InboundService, UnsubscribeTokens,
  SequencesService, AdvancedService, MaintenanceService,
]

@Module({ providers: SERVICES, exports: SERVICES })
export class DomainModule {}
