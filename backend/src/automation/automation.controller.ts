import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint } from '../auth/decorators'
import type { Actor } from '../policy/actor'
import { CreateRuleDto, RunListDto, SimulateDto, UpdateRuleDto } from './rules.dto'
import { RulesService } from './rules.service'

@ApiTags('Automations')
@Controller('automations')
export class AutomationController {
  constructor(private readonly rules: RulesService) {}

  @Get('rules')
  @Endpoint({ summary: 'List rules and starter automations', permission: 'automation.read' })
  list(@CurrentActor() actor: Actor) {
    return this.rules.list(actor)
  }

  @Post('rules')
  @Endpoint({ summary: 'Create a rule', permission: 'automation.edit' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateRuleDto) {
    return this.rules.create(actor, dto)
  }

  @Post('starters') @HttpCode(200)
  @Endpoint({ summary: 'Install the seven starter automations (disabled)', permission: 'automation.edit' })
  starters(@CurrentActor() actor: Actor) {
    return this.rules.installStarters(actor)
  }

  @Patch('rules/:id')
  @Endpoint({ summary: 'Update, pause or enable a rule', permission: 'automation.edit', errors: ['NOT_FOUND', 'REVISION_CONFLICT'] })
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateRuleDto) {
    return this.rules.update(actor, id, dto)
  }

  @Get('rules/:id/versions')
  @Endpoint({ summary: 'Rule version history', permission: 'automation.read', errors: ['NOT_FOUND'] })
  versions(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.rules.versions(actor, id)
  }

  @Post('simulate') @HttpCode(200)
  @Endpoint({ summary: 'Test-run with no side effects', permission: 'automation.read', errors: ['NOT_FOUND'] })
  simulate(@CurrentActor() actor: Actor, @Body() dto: SimulateDto) {
    return this.rules.simulate(actor, dto)
  }

  @Get('runs')
  @Endpoint({ summary: 'Execution history', permission: 'automation.read', cursor: 'creation time, newest first' })
  runs(@CurrentActor() actor: Actor, @Query() query: RunListDto) {
    return this.rules.runs(actor, query)
  }

  @Post('runs/:id/replay') @HttpCode(200)
  @Endpoint({ summary: 'Replay the unfinished actions of a failed run', permission: 'automation.replay', errors: ['NOT_FOUND', 'CONFLICT'] })
  replay(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.rules.replay(actor, id)
  }

  @Get('health')
  @Endpoint({ summary: 'Queue lag, retry backlog, terminal failures and disabled rules', permission: 'automation.read' })
  health(@CurrentActor() actor: Actor) {
    return this.rules.health(actor)
  }
}
