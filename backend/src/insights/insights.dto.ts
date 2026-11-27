import { IsBoolean, IsISO8601, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator'
import { PageQueryDto } from '../leads/lead.dto'

export class SavedViewDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  name: string

  @IsObject()
  filters: Record<string, string>

  @IsOptional() @IsBoolean()
  shared?: boolean
}

export class PreferencesDto {
  @IsOptional() @IsBoolean() emailDigest?: boolean
  @IsOptional() @IsBoolean() assignmentEmail?: boolean
}

export class ReportWindowDto {
  @IsOptional() @IsISO8601() from?: string
  @IsOptional() @IsISO8601() to?: string
}

export class AuditQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(128)
  leadId?: string
}
