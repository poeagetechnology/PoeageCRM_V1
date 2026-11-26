import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsObject, IsString, MaxLength, Min, ValidateNested } from 'class-validator'
import { POLICY_KEYS, PolicyKey } from './settings.types'
import type { SettingsPatch } from './settings.service'

export class UpdateSettingsDto {
  @IsInt() @Min(0)
  revision: number

  /** Settings sections to change; each is validated against the settings schema. */
  @IsObject()
  changes: SettingsPatch
}

export class ApprovePolicyDto {
  @IsIn(POLICY_KEYS)
  policy: PolicyKey
}

export class SourceDto {
  @IsString() @IsNotEmpty() @MaxLength(40) id: string
  @IsString() @IsNotEmpty() @MaxLength(60) label: string
  @IsString() @IsNotEmpty() @MaxLength(40) type: string
  @IsBoolean() active: boolean
}

export class SaveSourcesDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SourceDto)
  sources: SourceDto[]
}
