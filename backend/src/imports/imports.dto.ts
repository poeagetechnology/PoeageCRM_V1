import { IsIn, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator'

export class ImportPreviewDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  fileName: string

  /** CSV text, at most 2 MB and 5000 rows. */
  @IsString() @IsNotEmpty()
  content: string

  /** CSV heading to lead field. Omit to get the headings and a suggested mapping. */
  @IsOptional() @IsObject()
  mapping?: Record<string, string>

  @IsOptional() @IsString() @MaxLength(40)
  source?: string

  @IsOptional() @IsString() @MaxLength(100)
  campaignId?: string
}

export class ImportConfirmDto {
  @IsIn(['skip', 'create'])
  duplicateAction: 'skip' | 'create'
}
