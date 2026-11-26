import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { PageQueryDto } from './lead.dto'

export class DuplicateListDto extends PageQueryDto {
  @IsOptional() @IsIn(['pending', 'dismissed', 'merged'])
  status?: 'pending' | 'dismissed' | 'merged'
}

export class DismissDuplicateDto {
  @IsString() @IsNotEmpty() @MaxLength(500)
  reason: string
}

export class MergeDto {
  @IsString() @IsNotEmpty() @MaxLength(128)
  survivorId: string

  @IsInt() @Min(0)
  survivorRevision: number

  @IsInt() @Min(0)
  otherRevision: number

  /** Fields whose value should come from the record being merged away. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true })
  useOtherFor?: string[]

  @IsString() @IsNotEmpty() @MaxLength(500)
  reason: string
}
