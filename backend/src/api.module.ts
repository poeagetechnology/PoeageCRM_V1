import { DynamicModule, Injectable, Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { AuthGuard } from './auth/auth.guard'
import { Clock } from './common/clock'
import { ApiExceptionFilter } from './common/exception.filter'
import { AppConfig } from './config/config'
import { CoreModule } from './core.module'
import { HealthController } from './health/health.controller'
import { IntakeController } from './intake/intake.controller'
import { IntakeService } from './intake/intake.service'
import { DuplicatesController, FollowUpsController, LeadsController } from './leads/leads.controller'
import { LeadsDomainModule } from './leads/leads.module'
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
        LeadsDomainModule,
      ],
      controllers: [HealthController, SettingsController, LeadsController, FollowUpsController, DuplicatesController, IntakeController],
      providers: [
        IntakeService,
        { provide: APP_GUARD, useClass: ClientThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    }
  }
}
