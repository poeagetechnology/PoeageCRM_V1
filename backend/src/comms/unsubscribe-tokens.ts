import { Inject, Injectable } from '@nestjs/common'
import { hmac, safeEqual } from '../common/hash'
import { APP_CONFIG, AppConfig } from '../config/config'

/** Signed links that identify a lead and channel without exposing contact details. */
@Injectable()
export class UnsubscribeTokens {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  create(workspaceId: string, leadId: string, channel: string): string {
    const payload = Buffer.from(JSON.stringify([workspaceId, leadId, channel])).toString('base64url')
    return `${payload}.${hmac(this.config.unsubscribeSecret, payload)}`
  }

  url(workspaceId: string, leadId: string, channel: string) {
    return `${this.config.publicApiUrl}/api/v1/unsubscribe/${this.create(workspaceId, leadId, channel)}`
  }

  read(token: string): { workspaceId: string; leadId: string; channel: 'email' | 'whatsapp' } | null {
    const [payload, signature] = String(token).split('.')
    if (!payload || !signature || !safeEqual(hmac(this.config.unsubscribeSecret, payload), signature)) return null
    try {
      const [workspaceId, leadId, channel] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
      return ['email', 'whatsapp'].includes(channel) ? { workspaceId, leadId, channel } : null
    } catch {
      return null
    }
  }
}
