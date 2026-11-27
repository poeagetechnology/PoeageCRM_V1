import { DynamicModule, Module } from '@nestjs/common'
import { Clock } from './common/clock'
import { AppConfig } from './config/config'
import { CoreModule } from './core.module'
import { DomainModule } from './domain.module'
import { JobHandlers } from './jobs/job-handlers'
import { JobRunner } from './jobs/job-runner'

@Module({})
export class WorkerModule {
  static register(config: AppConfig, clock?: Clock): DynamicModule {
    return { module: WorkerModule, imports: [CoreModule.register(config, clock), DomainModule], providers: [JobHandlers, JobRunner] }
  }
}
