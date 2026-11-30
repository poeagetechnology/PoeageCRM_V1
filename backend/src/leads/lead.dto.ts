import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsString,
  IsUrl, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator'
import {
  CALL_OUTCOMES, Channel, CHANNELS, CONSENT_STATUSES, ConsentStatus, FOLLOW_UP_TYPES, FollowUpType, INTENT_SIGNALS,
  IntentSignal, LeadPriority, LeadStage, LOGGABLE_ACTIVITY_TYPES, LoggableActivityType, LOSS_REASONS, LossReason, PRIORITIES, STAGES,
} from './lead.types'

export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)
/** Empty text from a form means "not provided" (null clears the field on update). */
export const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value)

export class PageQueryDto {
  @IsOptional() @IsString() @MaxLength(600)
  cursor?: string

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  pageSize?: number
}

export const LIST_SORTS = ['updatedAt', 'createdAt', 'score', 'nextFollowUpAt'] as const

export class LeadFilterDto extends PageQueryDto {
  /** Email or phone: exact normalized match. Otherwise: prefix of the contact or company name. */
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  search?: string

  @IsOptional() @IsIn([...STAGES, 'open'])
  status?: LeadStage | 'open'

  /** A user ID, "me" or "unassigned". */
  @IsOptional() @IsString() @MaxLength(128)
  owner?: string

  @IsOptional() @IsString() @MaxLength(40)
  source?: string

  @IsOptional() @IsIn(PRIORITIES)
  priority?: LeadPriority

  @IsOptional() @IsIn(['overdue', 'today', 'week', 'none'])
  due?: 'overdue' | 'today' | 'week' | 'none'

  @IsOptional() @IsIn(['true', 'false'])
  archived?: 'true' | 'false'

  @IsOptional() @IsIn(LIST_SORTS)
  sort?: (typeof LIST_SORTS)[number]

  @IsOptional() @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc'
}

export class QualificationDto {
  @IsOptional() @IsString() @MaxLength(1000) need?: string
  @IsOptional() @IsString() @MaxLength(1000) fit?: string
  @IsOptional() @IsString() @MaxLength(500) authority?: string
  @IsOptional() @IsBoolean() decisionMaker?: boolean
  @IsOptional() @IsString() @MaxLength(500) budget?: string
  @IsOptional() @IsString() @MaxLength(500) decisionProcess?: string
  @IsOptional() @IsString() @MaxLength(500) timing?: string
  @IsOptional() @IsString() @MaxLength(500) nextStep?: string
}

class LeadFieldsDto {
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  contactRole?: string | null

  @IsOptional() @Transform(emptyToNull) @IsEmail() @MaxLength(254)
  email?: string | null

  @IsOptional() @Transform(emptyToNull) @Matches(/^\+?[0-9()\s.-]{6,30}$/, { message: 'phone must be a phone number' })
  phone?: string | null

  @IsOptional() @Transform(emptyToNull)
  @IsUrl({ require_protocol: false, protocols: ['http', 'https'] }) @MaxLength(300)
  website?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  industry?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  region?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  serviceInterest?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(200)
  sourceDetail?: string | null

  @IsOptional() @IsIn(PRIORITIES)
  priority?: LeadPriority

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(1e12)
  estimatedValue?: number | null

  @IsOptional() @Transform(emptyToNull) @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter code such as INR' })
  currency?: string | null

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsIn(CHANNELS)
  preferredChannel?: Channel | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(5000)
  notes?: string | null

  @IsOptional() @ValidateNested() @Type(() => QualificationDto)
  qualification?: QualificationDto

  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsIn(INTENT_SIGNALS, { each: true })
  intentSignals?: IntentSignal[]

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(500)
  noFollowUpReason?: string | null

  @IsOptional() @IsBoolean()
  isTest?: boolean
}

export class CreateLeadDto extends LeadFieldsDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  name: string

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  company: string

  @IsOptional() @Transform(trim) @IsString() @MaxLength(40)
  source?: string

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  campaignId?: string | null

  /** New leads always start in "new"; the field is accepted for API compatibility. */
  @IsOptional() @IsIn(['new'], { message: 'new leads start in the "new" stage' })
  status?: 'new'

  @IsOptional() @IsString() @MaxLength(128)
  assignedTo?: string | null

  /** Required to proceed when matching records exist. */
  @IsOptional() @IsBoolean()
  acknowledgeDuplicates?: boolean
}

export class UpdateLeadDto extends LeadFieldsDto {
  @IsInt() @Min(0)
  revision: number

  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  name?: string

  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  company?: string
}

export class RevisionDto {
  @IsInt() @Min(0)
  revision: number
}

export class AssignLeadDto extends RevisionDto {
  /** null returns the lead to the unassigned queue. */
  @ValidateIf((_, v) => v !== null) @IsString() @IsNotEmpty() @MaxLength(128)
  assigneeId: string | null

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string
}

export class ContactAttemptDto {
  @IsIn(['call', 'email', 'whatsapp', 'meeting'])
  type: 'call' | 'email' | 'whatsapp' | 'meeting'

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(500)
  summary: string

  @IsOptional() @IsIn(CALL_OUTCOMES)
  outcome?: string

  @IsOptional() @IsISO8601()
  occurredAt?: string
}

export class NewFollowUpDto {
  @IsIn(FOLLOW_UP_TYPES)
  type: FollowUpType

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(200)
  title: string

  @IsISO8601()
  dueAt: string

  @IsOptional() @IsString() @MaxLength(2000)
  notes?: string

  @IsOptional() @IsString() @MaxLength(128)
  ownerId?: string
}

export class ProposalDto {
  @Transform(trim) @IsString() @MaxLength(2000)
  summary: string

  @IsOptional() @IsISO8601()
  decisionDate?: string
}

export class NegotiationDto {
  @Transform(trim) @IsString() @MaxLength(2000)
  objections: string

  @IsOptional() @IsISO8601()
  decisionDate?: string

  @IsOptional() @IsString() @MaxLength(1000)
  commitment?: string
}

export class StageEvidenceDto extends RevisionDto {
  @IsOptional() @ValidateNested() @Type(() => ContactAttemptDto)
  contactAttempt?: ContactAttemptDto

  @IsOptional() @ValidateNested() @Type(() => QualificationDto)
  qualification?: QualificationDto

  @IsOptional() @ValidateNested() @Type(() => ProposalDto)
  proposal?: ProposalDto

  @IsOptional() @ValidateNested() @Type(() => NegotiationDto)
  negotiation?: NegotiationDto

  @IsOptional() @ValidateNested() @Type(() => NewFollowUpDto)
  followUp?: NewFollowUpDto

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(500)
  noFollowUpReason?: string | null

  @IsOptional() @IsIn(LOSS_REASONS)
  lossReason?: LossReason

  @IsOptional() @IsString() @MaxLength(1000)
  lossNote?: string
}

export class ChangeStatusDto extends StageEvidenceDto {
  @IsIn(STAGES)
  status: LeadStage

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string
}

export class ReopenLeadDto extends StageEvidenceDto {
  @IsIn(['new', 'contacted', 'qualified', 'nurture'])
  status: LeadStage

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(500)
  reason: string
}

export class ArchiveLeadDto extends RevisionDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(500)
  reason: string
}

export class LogActivityDto {
  @IsIn(LOGGABLE_ACTIVITY_TYPES)
  type: LoggableActivityType

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(500)
  summary: string

  @IsOptional() @IsIn(['outbound', 'inbound'])
  direction?: 'outbound' | 'inbound'

  @IsOptional() @IsIn(CALL_OUTCOMES)
  outcome?: string

  @IsOptional() @IsString() @MaxLength(5000)
  details?: string

  @IsOptional() @IsInt() @Min(0) @Max(1440)
  durationMinutes?: number

  @IsOptional() @IsISO8601()
  occurredAt?: string
}

export class UpdateFollowUpDto {
  @IsIn(['reschedule', 'complete', 'cancel'])
  action: 'reschedule' | 'complete' | 'cancel'

  @ValidateIf((o) => o.action === 'reschedule') @IsISO8601()
  dueAt?: string

  @ValidateIf((o) => o.action === 'complete') @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(1000)
  outcome?: string

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string
}

export class FollowUpListDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending', 'completed', 'cancelled'])
  status?: 'pending' | 'completed' | 'cancelled'

  @IsOptional() @IsString() @MaxLength(128)
  owner?: string

  /** Day boundaries use the workspace time zone. */
  @IsOptional() @IsIn(['overdue', 'today', 'week'])
  due?: 'overdue' | 'today' | 'week'

  @IsOptional() @IsISO8601()
  from?: string

  @IsOptional() @IsISO8601()
  to?: string
}

export class ConsentDto extends RevisionDto {
  @IsIn(CHANNELS)
  channel: Channel

  @IsIn(CONSENT_STATUSES)
  status: ConsentStatus

  /** How the preference was obtained, e.g. "web form checkbox" or "verbal on call". */
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(200)
  source: string
}

export class TouchDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(40)
  source: string

  @IsOptional() @IsString() @MaxLength(200)
  sourceDetail?: string

  @IsOptional() @IsString() @MaxLength(100)
  campaignId?: string

  @IsOptional() @IsISO8601()
  occurredAt?: string
}

/** For values that may be omitted but never cleared: null is validated and rejected. */
const sent = (_: object, value: unknown) => value !== undefined

export class ClientDetailsDto {
  @ValidateIf(sent) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) name?: string
  @ValidateIf(sent) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) company?: string
  @ValidateIf(sent) @Transform(trim) @IsEmail() @MaxLength(254) email?: string
  @ValidateIf(sent) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(30) phone?: string
  @ValidateIf(sent) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100) industry?: string
  @IsOptional() @IsString() @MaxLength(300) address?: string
  /** Delivery owner for the Client; validated separately from sales ownership. */
  @IsOptional() @IsString() @MaxLength(128) assignedPM?: string
  /** Only set when business policy supplies a confirmed value. */
  @IsOptional() @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(1e12) confirmedTotalValue?: number
}

export class ConvertLeadDto {
  @IsOptional() @IsInt() @Min(0)
  revision?: number

  /** Record Won and convert in one transaction (authorized converters only). */
  @IsOptional() @IsBoolean()
  markWon?: boolean

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(128)
  existingClientId?: string

  @IsOptional() @ValidateNested() @Type(() => ClientDetailsDto)
  client?: ClientDetailsDto
}

export class ConversionRequestDto extends ConvertLeadDto {
  @IsOptional() @IsString() @MaxLength(1000)
  note?: string
}

export class ConversionDecisionDto {
  @IsIn(['approve', 'reject'])
  decision: 'approve' | 'reject'

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(128)
  existingClientId?: string

  @IsOptional() @ValidateNested() @Type(() => ClientDetailsDto)
  client?: ClientDetailsDto
}
