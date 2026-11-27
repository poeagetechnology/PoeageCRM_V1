import { DynamicModule, Injectable, Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { AdvancedController } from './advanced/advanced.controller'
import { AiController, CallbacksController, DraftsController } from './ai/ai.controller'
import { AuthGuard } from './auth/auth.guard'
import { AutomationController } from './automation/automation.controller'
import { Clock } from './common/clock'
import { ApiExceptionFilter } from './common/exception.filter'
import { AppConfig } from './config/config'
import { CoreModule } from './core.module'
import { DomainModule } from './domain.module'
import { HealthController } from './health/health.controller'
import { ImportsController } from './imports/imports.controller'
import { InsightsController, LeadExportController } from './insights/insights.controller'
import { IntakeController } from './intake/intake.controller'
import { DuplicatesController, FollowUpsController, LeadsController } from './leads/leads.controller'
import { SettingsController } from './settings/settings.controller'

@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  /** Per client address, and per public form so one form cannot exhaust another's budget. */
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    return `${req.ip}:${req.params?.formId ?? req.params?.integrationId ?? ''}`
  }
}

@Module({})
export class ApiModule {
  static register(config: AppConfig, clock?: Clock): DynamicModule {
    return {
      module: ApiModule,
      imports: [
        CoreModule.register(config, clock),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: config.rateLimits.defaultPerMinute }] }),
        DomainModule,
      ],
      controllers: [
        HealthController, SettingsController,
        // Must precede LeadsController so "/leads/export" is matched first.
        LeadExportController,
        LeadsController, FollowUpsController, DuplicatesController, IntakeController, ImportsController, InsightsController,
        AutomationController, AiController, DraftsController, CallbacksController, AdvancedController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: ClientThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    }
  }
}
