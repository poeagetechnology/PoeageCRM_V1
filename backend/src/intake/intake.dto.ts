import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateNested,
} from 'class-validator'
import { emptyToNull, trim } from '../leads/lead.dto'
import { CHANNELS, Channel } from '../leads/lead.types'

export class IntakeConsentDto {
  @IsBoolean()
  accepted: boolean

  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsIn(CHANNELS, { each: true })
  channels?: Channel[]
}

/**
 * Public submission. Ownership, stage, score and workspace are deliberately not
 * accepted: unknown fields are rejected.
 */
export class IntakeSubmissionDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  name: string

  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  company: string

  @IsOptional() @Transform(emptyToNull) @IsEmail() @MaxLength(254)
  email?: string | null

  @IsOptional() @Transform(emptyToNull) @Matches(/^\+?[0-9()\s.-]{6,30}$/, { message: 'phone must be a phone number' })
  phone?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(300)
  website?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  industry?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  contactRole?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  serviceInterest?: string | null

  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(100)
  region?: string | null

  @IsOptional() @IsString() @MaxLength(3000)
  message?: string

  @IsOptional() @IsIn(['enquiry', 'demo', 'quote'])
  requestType?: 'enquiry' | 'demo' | 'quote'

  @IsOptional() @ValidateNested() @Type(() => IntakeConsentDto)
  consent?: IntakeConsentDto

  /** Required by referral and partner forms. */
  @IsOptional() @IsBoolean()
  permissionNoticeAcknowledged?: boolean

  /** Client-generated ID that makes redelivery safe. */
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,100}$/)
  submissionId?: string

  @IsOptional() @IsObject()
  utm?: Record<string, string>

  /** Honeypot: humans never see or fill this field. */
  @IsOptional() @IsString() @MaxLength(200)
  faxNumber?: string
}

export class CreateIntakeFormDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name: string

  @IsIn(['public', 'signed'])
  mode: 'public' | 'signed'

  @IsString() @IsNotEmpty() @MaxLength(40)
  source: string

  @IsOptional() @IsString() @MaxLength(200)
  sourceDetail?: string

  @IsOptional() @IsString() @MaxLength(100)
  campaignId?: string

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true })
  allowedOrigins?: string[]

  @IsOptional() @IsString() @MaxLength(1000)
  consentText?: string

  @IsOptional() @IsBoolean()
  requireConsent?: boolean
}

export class UpdateIntakeFormDto {
  @IsOptional() @IsBoolean()
  enabled?: boolean

  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name?: string

  @IsOptional() @IsString() @MaxLength(100)
  campaignId?: string

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true })
  allowedOrigins?: string[]

  @IsOptional() @IsString() @MaxLength(1000)
  consentText?: string

  @IsOptional() @IsBoolean()
  requireConsent?: boolean

  @IsOptional() @IsBoolean()
  rotateSecret?: boolean
}
