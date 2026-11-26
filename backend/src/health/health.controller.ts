import { Controller, Get } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { PublicEndpoint } from '../auth/decorators'
import { ApiError } from '../common/errors'
import { describeError, log } from '../common/logger'
import { Store } from '../data/store'

@ApiTags('Health')
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly store: Store) {}

  @Get()
  @PublicEndpoint({ summary: 'Liveness' })
  live() {
    return { status: 'ok' }
  }

  @Get('ready')
  @PublicEndpoint({ summary: 'Readiness (checks the database)' })
  async ready() {
    try {
      await this.store.db.collection('_health').limit(1).get()
    } catch (error) {
      log('error', 'readiness_failed', { error: describeError(error) })
      throw new ApiError('PROVIDER_UNAVAILABLE', 'The database is not reachable.')
    }
    return { status: 'ready' }
  }
}
