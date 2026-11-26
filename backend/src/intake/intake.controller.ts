import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Req } from '@nestjs/common'
import { ApiHeader, ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint, PublicEndpoint, RateLimit } from '../auth/decorators'
import type { RawBodyRequest } from '../bootstrap'
import type { Actor } from '../policy/actor'
import { CreateIntakeFormDto, IntakeSubmissionDto, UpdateIntakeFormDto } from './intake.dto'
import { IntakeService } from './intake.service'

@ApiTags('Intake')
@Controller()
export class IntakeController {
  constructor(private readonly intake: IntakeService) {}

  @Post('intake/forms/:formId') @HttpCode(202)
  @RateLimit('intakePerMinute')
  @PublicEndpoint({
    summary: 'Website, partner or signed-webhook submission',
    errors: ['NOT_FOUND', 'UNAUTHENTICATED', 'FORBIDDEN', 'PAYLOAD_TOO_LARGE'],
    response: '{received: true}. Signed forms send X-Poeage-Timestamp (unix seconds) and X-Poeage-Signature = hex HMAC-SHA256 of "<timestamp>.<raw body>". Redelivery of the same submission creates one lead.',
  })
  @ApiHeader({ name: 'X-Poeage-Timestamp', required: false })
  @ApiHeader({ name: 'X-Poeage-Signature', required: false })
  submit(
    @Param('formId') formId: string,
    @Body() dto: IntakeSubmissionDto,
    @Req() req: RawBodyRequest,
    @Headers('origin') origin?: string,
    @Headers('x-poeage-timestamp') timestamp?: string,
    @Headers('x-poeage-signature') signature?: string,
  ) {
    return this.intake.submit(formId, dto, { origin, timestamp, signature, rawBody: req.rawBody })
  }

  @Get('intake-forms')
  @Endpoint({ summary: 'List intake forms', permission: 'intake.manage' })
  list(@CurrentActor() actor: Actor) {
    return this.intake.listForms(actor)
  }

  @Post('intake-forms')
  @Endpoint({ summary: 'Create a public or signed intake form (secret returned once)', permission: 'intake.manage' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateIntakeFormDto) {
    return this.intake.createForm(actor, dto)
  }

  @Patch('intake-forms/:id')
  @Endpoint({ summary: 'Update, disable or rotate the secret of a form', permission: 'intake.manage', errors: ['NOT_FOUND'] })
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateIntakeFormDto) {
    return this.intake.updateForm(actor, id, dto)
  }
}
