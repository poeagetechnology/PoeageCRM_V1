import { Body, Controller, Get, Header, Headers, HttpCode, Param, Patch, Post, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint, PublicEndpoint, RateLimit } from '../auth/decorators'
import type { RawBodyRequest } from '../bootstrap'
import { IdempotencyService } from '../common/idempotency.service'
import type { Actor } from '../policy/actor'
import {
  ApproveDraftDto, CallbackDto, CreateDraftDto, CreateIntegrationDto, ReconcileDto, SendDraftDto, UpdateDraftDto,
} from './comms.dto'
import { DraftsService } from './drafts.service'
import { InboundService } from './inbound.service'

const SCOPE = 'Limited to leads the caller may see.'

@ApiTags('Outreach')
@Controller()
export class DraftsController {
  constructor(private readonly drafts: DraftsService, private readonly idempotency: IdempotencyService) {}

  @Get('leads/:id/drafts')
  @Endpoint({ summary: 'Drafts, send blockers and delivery records', permission: 'lead.read', scope: SCOPE, errors: ['NOT_FOUND'] })
  list(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.drafts.list(actor, id)
  }

  @Post('leads/:id/drafts')
  @Endpoint({ summary: 'Write a draft', permission: 'draft.create', scope: SCOPE, errors: ['NOT_FOUND'] })
  create(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CreateDraftDto) {
    return this.drafts.create(actor, id, dto)
  }

  @Patch('drafts/:id')
  @Endpoint({ summary: 'Revise a draft (voids approval on material change)', permission: 'draft.create', errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] })
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateDraftDto) {
    return this.drafts.update(actor, id, dto)
  }

  @Post('drafts/:id/approve') @HttpCode(200)
  @Endpoint({ summary: 'Approve a version for one recipient and channel', permission: 'draft.approve', errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] })
  approve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ApproveDraftDto) {
    return this.drafts.approve(actor, id, dto)
  }

  @Post('drafts/:id/send') @HttpCode(200)
  @Endpoint({
    summary: 'Queue an approved message', permission: 'draft.send', idempotent: true,
    errors: ['NOT_FOUND', 'APPROVAL_REQUIRED', 'CONSENT_REQUIRED', 'SUPPRESSED', 'FEATURE_DISABLED', 'PROVIDER_UNAVAILABLE'],
  })
  send(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: SendDraftDto, @Headers('idempotency-key') key?: string) {
    return this.idempotency.run(actor, `send:${id}`, key, dto, () => this.drafts.send(actor, id, dto.version))
  }

  @Post('deliveries/:id/reconcile') @HttpCode(200)
  @Endpoint({ summary: 'Resolve an unconfirmed delivery before any retry', permission: 'draft.send', errors: ['NOT_FOUND', 'CONFLICT'] })
  reconcile(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReconcileDto) {
    return this.drafts.reconcile(actor, id, dto)
  }
}

const page = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>`
  + `<body style="font-family:sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1>${body}</body>`

@ApiTags('Channel callbacks')
@Controller()
export class CallbacksController {
  constructor(private readonly inbound: InboundService) {}

  @Get('integrations')
  @Endpoint({ summary: 'Messaging callback integrations', permission: 'settings.edit' })
  integrations(@CurrentActor() actor: Actor) {
    return this.inbound.listIntegrations(actor)
  }

  @Post('integrations')
  @Endpoint({ summary: 'Create a callback integration (secret returned once)', permission: 'settings.edit' })
  createIntegration(@CurrentActor() actor: Actor, @Body() dto: CreateIntegrationDto) {
    return this.inbound.createIntegration(actor, dto)
  }

  @Post('callbacks/:integrationId') @HttpCode(200) @RateLimit('callbackPerMinute')
  @PublicEndpoint({ summary: 'Signed delivery, reply and opt-out callbacks (deduplicated)', errors: ['UNAUTHENTICATED', 'NOT_FOUND'] })
  callback(
    @Param('integrationId') integrationId: string,
    @Body() dto: CallbackDto,
    @Req() req: RawBodyRequest,
    @Headers('x-poeage-timestamp') timestamp?: string,
    @Headers('x-poeage-signature') signature?: string,
  ) {
    return this.inbound.callback(integrationId, dto, { timestamp, signature, rawBody: req.rawBody })
  }

  // Opening the link only asks for confirmation, so email scanners cannot unsubscribe people.
  @Get('unsubscribe/:token') @RateLimit('callbackPerMinute') @Header('Content-Type', 'text/html; charset=utf-8')
  @PublicEndpoint({ summary: 'Unsubscribe confirmation page', errors: ['NOT_FOUND'] })
  confirm(@Param('token') token: string) {
    this.inbound.describeUnsubscribe(token)
    return page('Unsubscribe', '<p>Stop receiving these messages?</p><form method="post"><button type="submit">Unsubscribe</button></form>')
  }

  @Post('unsubscribe/:token') @HttpCode(200) @RateLimit('callbackPerMinute') @Header('Content-Type', 'text/html; charset=utf-8')
  @PublicEndpoint({ summary: 'Unsubscribe (also serves one-click requests)', errors: ['NOT_FOUND'] })
  async unsubscribe(@Param('token') token: string) {
    await this.inbound.unsubscribe(token)
    return page('Unsubscribed', '<p>You will not receive further messages on this channel.</p>')
  }
}
