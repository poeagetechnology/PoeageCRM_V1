import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, StreamableFile } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint, RateLimit } from '../auth/decorators'
import { IdempotencyService } from '../common/idempotency.service'
import type { Actor } from '../policy/actor'
import { ImportConfirmDto, ImportPreviewDto } from './imports.dto'
import { ImportsService } from './imports.service'

@ApiTags('Imports')
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService, private readonly idempotency: IdempotencyService) {}

  @Get()
  @Endpoint({ summary: 'Recent imports', permission: 'lead.import' })
  list(@CurrentActor() actor: Actor) {
    return this.imports.list(actor)
  }

  @Post('preview') @HttpCode(200)
  @RateLimit('importPerMinute')
  @Endpoint({ summary: 'Parse, map, validate and duplicate-scan a CSV (writes no leads)', permission: 'lead.import', errors: ['PAYLOAD_TOO_LARGE'] })
  preview(@CurrentActor() actor: Actor, @Body() dto: ImportPreviewDto) {
    return this.imports.preview(actor, dto)
  }

  @Post(':id/confirm') @HttpCode(200)
  @Endpoint({ summary: 'Confirm, or resume, an import', permission: 'lead.import', idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] })
  confirm(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ImportConfirmDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `import:${id}`, key, dto, () => this.imports.confirm(actor, id, dto.duplicateAction))
  }

  @Get(':id')
  @Endpoint({ summary: 'Import status and totals', permission: 'lead.import', errors: ['NOT_FOUND'] })
  status(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.imports.status(actor, id)
  }

  @Get(':id/report')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="import-report.csv"')
  @Endpoint({ summary: 'Row-by-row CSV report with reasons', permission: 'lead.import', errors: ['NOT_FOUND'] })
  async report(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return new StreamableFile(Buffer.from(await this.imports.report(actor, id), 'utf8'))
  }
}
