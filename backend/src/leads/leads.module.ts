import { Module } from '@nestjs/common'
import { AssignmentService } from './assignment.service'
import { ConversionService } from './conversion.service'
import { DuplicatesService } from './duplicates.service'
import { EngagementService } from './engagement.service'
import { LeadsService } from './leads.service'

export const LEAD_PROVIDERS = [LeadsService, EngagementService, ConversionService, DuplicatesService, AssignmentService]

@Module({
  providers: LEAD_PROVIDERS,
  exports: LEAD_PROVIDERS,
})
export class LeadsDomainModule {}
