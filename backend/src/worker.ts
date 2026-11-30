// Run as its own process. Use "--once" for schedulers that invoke it repeatedly.
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { describeError, log } from './common/logger'
import { loadConfig } from './config/config'
import { JobRunner } from './jobs/job-runner'
import { MaintenanceService } from './jobs/maintenance.service'
import { WorkerModule } from './worker.module'

async function main() {
  const config = loadConfig()
  const context = await NestFactory.createApplicationContext(WorkerModule.register(config), { logger: ['error', 'warn'] })
  const runner = context.get(JobRunner)
  const maintenance = context.get(MaintenanceService)

  if (process.argv.includes('--once')) {
    await maintenance.schedulePeriodicWork()
    let total = 0
    for (let pass = 0; pass < 20; pass++) {
      const processed = await runner.tick()
      total += processed
      if (!processed) break
    }
    log('info', 'worker_pass_complete', { processed: total })
    await context.close()
    return
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => runner.stop())
  log('info', 'worker_started', { id: runner.id, projectId: config.projectId, emulators: config.usingEmulators })
  await runner.run(() => maintenance.schedulePeriodicWork())
  await context.close()
  log('info', 'worker_stopped', { id: runner.id })
}

main().catch((error) => {
  log('error', 'worker_start_failed', { error: describeError(error) })
  process.exit(1)
})
