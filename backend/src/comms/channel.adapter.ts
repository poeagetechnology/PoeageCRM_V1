export const CHANNEL_ADAPTERS = Symbol('CHANNEL_ADAPTERS')

export interface OutboundMessage {
  /** Stable per delivery. An adapter must pass it to the provider's idempotency mechanism. */
  idempotencyKey: string
  to: string
  from: { name: string; address: string }
  subject: string | null
  body: string
  templateName: string | null
}

export interface ChannelAdapter {
  readonly configured: boolean
  readonly name: string
  send(message: OutboundMessage): Promise<{ providerMessageId: string }>
  /** Present only if the provider can answer "did you accept this key?". */
  lookup?(idempotencyKey: string): Promise<{ sent: boolean; providerMessageId?: string }>
}

/** The provider definitely did not accept the message. Any other failure is "uncertain". */
export class DeliveryRejectedError extends Error {}

/**
 * No messaging vendor has been selected, so nothing can be sent. Implement
 * ChannelAdapter for the approved provider and register it under CHANNEL_ADAPTERS.
 */
export class UnconfiguredChannelAdapter implements ChannelAdapter {
  readonly configured = false
  readonly name = 'unconfigured'

  async send(): Promise<never> {
    throw new DeliveryRejectedError('No messaging provider is configured.')
  }
}

export type ChannelAdapters = Record<'email' | 'whatsapp', ChannelAdapter>

export const defaultAdapters = (): ChannelAdapters => ({
  email: new UnconfiguredChannelAdapter(),
  whatsapp: new UnconfiguredChannelAdapter(),
})
