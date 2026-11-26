import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Auth } from 'firebase-admin/auth'
import { ApiError } from '../common/errors'
import { describeError, log } from '../common/logger'
import { APP_CONFIG, AppConfig } from '../config/config'
import { FIREBASE_AUTH } from '../firebase/firebase'
import type { Permission } from '../policy/permissions'
import { MembershipService } from '../workspace/membership.service'
import { IS_PUBLIC, REQUIRED_PERMISSION } from './decorators'

/**
 * Verifies the Firebase ID token, resolves current workspace membership from
 * server records, then enforces the route permission.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(FIREBASE_AUTH) private readonly auth: Auth,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly members: MembershipService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true

    const request = context.switchToHttp().getRequest()
    const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(String(request.headers.authorization ?? ''))
    if (!match) throw new ApiError('UNAUTHENTICATED', 'Sign in to continue.')

    let decoded
    try {
      decoded = await this.auth.verifyIdToken(match[1], this.config.checkRevokedTokens)
    } catch (error) {
      log('warn', 'token_rejected', { requestId: request.requestId, reason: describeError(error) })
      throw new ApiError('UNAUTHENTICATED', 'Your session has expired or is invalid. Sign in again.')
    }

    const header = request.headers['x-workspace-id']
    request.actor = await this.members.resolve(
      { uid: decoded.uid, email: decoded.email ?? '', name: (decoded.name as string) || decoded.email || decoded.uid },
      typeof header === 'string' ? header : undefined,
    )

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(REQUIRED_PERMISSION, targets)
    if (permission) request.actor.require(permission)
    return true
  }
}
