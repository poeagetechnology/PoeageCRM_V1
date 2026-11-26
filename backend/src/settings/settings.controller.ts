import { Body, Controller, Get, HttpCode, Patch, Post, Put } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { CurrentActor, Endpoint } from '../auth/decorators'
import { forbidden } from '../common/errors'
import type { Actor } from '../policy/actor'
import { MembershipService } from '../workspace/membership.service'
import { ApprovePolicyDto, SaveSourcesDto, UpdateSettingsDto } from './settings.dto'
import { SettingsService } from './settings.service'

@ApiTags('Session and settings')
@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService, private readonly members: MembershipService) {}

  @Get('auth/me')
  @Endpoint({ summary: 'Verified user, active workspace and effective permissions' })
  async me(@CurrentActor() actor: Actor) {
    const workspace = await this.members.list(actor.workspaceId)
    return { ...actor.describe(), memberCount: workspace.length }
  }

  @Get('settings')
  @Endpoint({ summary: 'Lead settings (full for administrators, a safe subset otherwise)' })
  async get(@CurrentActor() actor: Actor) {
    if (!actor.can('lead.read') && !actor.can('settings.read')) throw forbidden()
    const settings = await this.settings.get(actor.workspaceId)
    return actor.can('settings.edit') || actor.role === 'super_admin' && actor.can('settings.read')
      ? { ...settings, full: true }
      : { ...this.settings.publicView(settings), full: false }
  }

  @Patch('settings')
  @Endpoint({ summary: 'Update settings sections', permission: 'settings.edit', errors: ['REVISION_CONFLICT'] })
  async update(@CurrentActor() actor: Actor, @Body() dto: UpdateSettingsDto) {
    return { ...(await this.settings.update(actor, dto.changes, dto.revision)), full: true }
  }

  @Post('settings/policy-approvals') @HttpCode(200)
  @Endpoint({ summary: 'Sign off a proposed policy', permission: 'settings.edit', scope: 'Workspace admins only.' })
  async approve(@CurrentActor() actor: Actor, @Body() dto: ApprovePolicyDto) {
    return { ...(await this.settings.approvePolicy(actor, dto.policy)), full: true }
  }

  @Get('settings/sources')
  @Endpoint({ summary: 'Configured lead sources', permission: 'lead.read' })
  async sources(@CurrentActor() actor: Actor) {
    return { items: await this.settings.sources(actor.workspaceId) }
  }

  @Put('settings/sources')
  @Endpoint({ summary: 'Replace the source list (removed sources are deactivated)', permission: 'settings.edit' })
  async saveSources(@CurrentActor() actor: Actor, @Body() dto: SaveSourcesDto) {
    return { items: await this.settings.saveSources(actor, dto.sources) }
  }

  @Get('members')
  @Endpoint({ summary: 'Members and who may own leads', permission: 'lead.read' })
  async listMembers(@CurrentActor() actor: Actor) {
    const [all, eligible] = await Promise.all([this.members.list(actor.workspaceId), this.members.eligibleOwners(actor.workspaceId)])
    const eligibleIds = new Set(eligible.map((m) => m.uid))
    const showEmail = actor.can('settings.edit')
    return {
      items: all.map((m) => ({
        uid: m.uid, name: m.name, role: m.role, eligibleOwner: eligibleIds.has(m.uid), ...(showEmail ? { email: m.email } : {}),
      })),
    }
  }
}
