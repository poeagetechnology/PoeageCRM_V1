import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateIf,
} from 'class-validator'
import { PRIORITIES, STAGES } from '../leads/lead.types'

export class BulkPreviewDto {
  @IsIn(['assign', 'archive', 'set_priority'])
  action: 'assign' | 'archive' | 'set_priority'

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true })
  leadIds: string[]

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString()
  assigneeId?: string | null

  @IsOptional() @IsIn(PRIORITIES)
  priority?: 'low' | 'medium' | 'high'

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string
}

export class PipelineDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  name: string

  /** Items: {id, label, canonical}. */
  @IsArray() @ArrayMinSize(8) @ArrayMaxSize(30)
  stages: object[]
}

export class ActivatePipelineDto {
  @ValidateIf((_, v) => v !== null) @IsString()
  pipelineId: string | null
}

export class PipelineStageDto {
  @IsString() @IsNotEmpty() stageId: string
  @IsInt() @Min(0) revision: number
}

export class SequenceDto {
  @IsString() @IsNotEmpty() @MaxLength(80)
  name: string

  /** Items: {delayBusinessMinutes, type, title, draft?}. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12)
  steps: object[]

  @IsOptional() @IsBoolean() active?: boolean
  @IsOptional() @IsBoolean() stopOnReply?: boolean
  @IsOptional() @IsBoolean() stopOnClosure?: boolean
}

export class CalibrationDecisionDto {
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject'
}

export class RollbackDto {
  @IsInt() @Min(1)
  version: number
}

export class ResearchScheduleDto {
  @IsString() @IsNotEmpty() @MaxLength(80) name: string
  @IsOptional() @IsIn(STAGES) stage?: string
  @IsOptional() @IsString() @MaxLength(40) source?: string
  @IsInt() @Min(7) @Max(180) cadenceDays: number
  @IsInt() @Min(1) @Max(20) maxLeadsPerRun: number
}

export class UpdateResearchScheduleDto {
  @IsBoolean() active: boolean
}

export class LandingPageDto {
  @IsString() @IsNotEmpty() @MaxLength(100) title: string
  @IsString() @IsNotEmpty() @MaxLength(200) headline: string
  @IsString() @MaxLength(4000) body: string
  @IsOptional() @IsString() @MaxLength(40) buttonLabel?: string
  @IsOptional() @IsString() @MaxLength(1000) consentText?: string
  @IsOptional() @IsString() @MaxLength(100) campaignId?: string
}

export class AttributionQueryDto {
  @IsIn(['first_touch', 'last_touch', 'linear', 'position_based']) model: string
  @IsOptional() @IsString() from?: string
  @IsOptional() @IsString() to?: string
}
