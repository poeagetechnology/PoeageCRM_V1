import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { PageQueryDto } from '../leads/lead.dto'
import { EVENT_TYPES } from '../jobs/job.types'

export class CreateRuleDto {
  @IsString() @IsNotEmpty() @MaxLength(100)
  name: string

  @IsOptional() @IsString() @MaxLength(500)
  description?: string

  @IsIn(EVENT_TYPES)
  trigger: string

  /** Validated field-by-field by the rule validator. */
  @IsArray() @ArrayMaxSize(10)
  conditions: object[]

  @IsArray() @ArrayMaxSize(10)
  actions: object[]

  @IsOptional() @IsObject()
  limits?: { maxRunsPerLead?: number | null; cooldownMinutes?: number | null }

  @IsOptional() @IsBoolean()
  enabled?: boolean
}

export class UpdateRuleDto {
  /** Expected current version, to detect concurrent edits. */
  @IsOptional() @IsInt() @Min(1)
  version?: number

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100)
  name?: string

  @IsOptional() @IsString() @MaxLength(500)
  description?: string

  @IsOptional() @IsIn(EVENT_TYPES)
  trigger?: string

  @IsOptional() @IsArray() @ArrayMaxSize(10)
  conditions?: object[]

  @IsOptional() @IsArray() @ArrayMaxSize(10)
  actions?: object[]

  @IsOptional() @IsObject()
  limits?: { maxRunsPerLead?: number | null; cooldownMinutes?: number | null }

  @IsOptional() @IsBoolean()
  enabled?: boolean

  @IsOptional() @IsBoolean()
  paused?: boolean
}

export class RuleDefinitionDto {
  @IsIn(EVENT_TYPES) trigger: string
  @IsArray() conditions: object[]
  @IsArray() actions: object[]
  @IsOptional() @IsObject() limits?: { maxRunsPerLead?: number | null; cooldownMinutes?: number | null }
}

export class SimulateDto {
  @IsString() @IsNotEmpty() @MaxLength(128)
  leadId: string

  @IsOptional() @IsString() @MaxLength(128)
  ruleId?: string

  @IsOptional() @IsObject()
  definition?: RuleDefinitionDto
}

export class RunListDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending', 'success', 'skipped', 'failed', 'retrying'])
  status?: string

  @IsOptional() @IsString() @MaxLength(128)
  ruleId?: string

  @IsOptional() @IsString() @MaxLength(128)
  leadId?: string
}
