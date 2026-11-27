import { Type } from 'class-transformer'
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested,
} from 'class-validator'
import { ENRICHABLE_FIELDS } from './ai-validation'

export class ResearchDto {
  /** Text the user supplies as context. Treated as untrusted data. */
  @IsOptional() @IsString() @MaxLength(4000)
  context?: string
}

export class ReviewFieldDto {
  @IsIn(ENRICHABLE_FIELDS)
  field: string

  @IsOptional() @IsIn(['accept', 'edit', 'reject'])
  decision?: 'accept' | 'edit' | 'reject'

  @IsOptional() @IsString() @MaxLength(300)
  value?: string

  @IsOptional() @IsBoolean()
  confirmStale?: boolean

  @IsOptional() @IsBoolean()
  reportInaccurate?: boolean
}

export class QualificationNotesDto {
  @IsString() @IsNotEmpty() @MaxLength(6000)
  notes: string
}

export class MeetingNotesDto {
  @IsString() @IsNotEmpty() @MaxLength(30_000)
  transcript: string
}

export class AiDraftDto {
  @IsIn(['email', 'whatsapp'])
  channel: 'email' | 'whatsapp'

  @IsString() @IsNotEmpty() @MaxLength(200)
  service: string

  @IsString() @IsNotEmpty() @MaxLength(60)
  tone: string

  @IsOptional() @IsString() @MaxLength(100)
  templateName?: string
}

export class ChatMessageDto {
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant'

  @IsString() @IsNotEmpty() @MaxLength(4000)
  content: string
}

export class ChatDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => ChatMessageDto)
  messages: ChatMessageDto[]
}
