import { IsIn, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator'

export class CreateDraftDto {
  @IsIn(['email', 'whatsapp'])
  channel: 'email' | 'whatsapp'

  @IsOptional() @IsString() @MaxLength(200)
  subject?: string

  @IsString() @IsNotEmpty() @MaxLength(8000)
  body: string

  @IsOptional() @IsString() @MaxLength(100)
  templateName?: string
}

export class UpdateDraftDto {
  @IsInt() @Min(1)
  version: number

  @IsOptional() @IsString() @MaxLength(200)
  subject?: string

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(8000)
  body?: string

  @IsOptional() @IsString() @MaxLength(100)
  templateName?: string
}

export class ApproveDraftDto {
  @IsInt() @Min(1)
  version: number

  /** The exact recipient the approver saw. */
  @IsString() @IsNotEmpty() @MaxLength(254)
  recipient: string
}

export class SendDraftDto {
  @IsInt() @Min(1)
  version: number
}

export class ReconcileDto {
  @IsOptional() @IsIn(['confirmed_sent', 'confirmed_not_sent'])
  outcome?: 'confirmed_sent' | 'confirmed_not_sent'
}

export class CreateIntegrationDto {
  @IsIn(['email', 'whatsapp'])
  channel: 'email' | 'whatsapp'

  @IsString() @IsNotEmpty() @MaxLength(100)
  name: string
}

export class CallbackDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  eventId: string

  @IsIn(['delivered', 'bounced', 'failed', 'reply', 'opt_out'])
  type: 'delivered' | 'bounced' | 'failed' | 'reply' | 'opt_out'

  @IsOptional() @IsString() @MaxLength(200)
  providerMessageId?: string

  @IsOptional() @IsString() @MaxLength(254)
  from?: string

  @IsOptional() @IsString() @MaxLength(10_000)
  text?: string

  @IsOptional() @IsISO8601()
  occurredAt?: string
}
