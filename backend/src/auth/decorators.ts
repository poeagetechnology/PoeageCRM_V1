import { applyDecorators, createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import type { AppConfig } from '../config/config'
import { ERROR_STATUS, ErrorCode } from '../common/errors'
import type { Actor } from '../policy/actor'
import type { Permission } from '../policy/permissions'

export const IS_PUBLIC = 'isPublic'
export const REQUIRED_PERMISSION = 'requiredPermission'

export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext): Actor =>
  context.switchToHttp().getRequest().actor)

const errorSchema = (codes: ErrorCode[]) => ({
  type: 'object' as const,
  properties: {
    error: {
      type: 'object' as const,
      properties: {
        code: { type: 'string' as const, enum: codes },
        message: { type: 'string' as const },
        details: { type: 'object' as const },
        requestId: { type: 'string' as const },
      },
      required: ['code', 'message'],
    },
  },
})

export interface EndpointDoc {
  summary: string
  /** Required permission. Omitted only for endpoints any member may call. */
  permission?: Permission
  /** Describes how record scope applies beyond the permission itself. */
  scope?: string
  idempotent?: boolean
  cursor?: string
  errors?: ErrorCode[]
  response?: string
}

function describe(doc: EndpointDoc, isPublic: boolean) {
  const lines = [
    isPublic ? 'Access: public (no sign-in).' : `Permission: ${doc.permission ?? 'any workspace member'}.`,
    doc.scope ? `Scope: ${doc.scope}` : '',
    doc.cursor ? `Pagination: cursor; ordered by ${doc.cursor}, then document ID. Returns {items, nextCursor, pageSize}.` : '',
    doc.idempotent ? 'Retries: send Idempotency-Key. The same key and body return the first response; a different body returns IDEMPOTENCY_CONFLICT.' : '',
    doc.response ? `Response: ${doc.response}` : '',
  ]
  return lines.filter(Boolean).join('\n\n')
}

function apiDocs(doc: EndpointDoc, isPublic: boolean) {
  const codes = new Set<ErrorCode>([...(doc.errors ?? []), 'VALIDATION_ERROR', 'RATE_LIMITED'])
  if (!isPublic) for (const c of ['UNAUTHENTICATED', 'FORBIDDEN'] as const) codes.add(c)
  const byStatus = new Map<number, ErrorCode[]>()
  for (const code of codes) byStatus.set(ERROR_STATUS[code], [...(byStatus.get(ERROR_STATUS[code]) ?? []), code])
  return [
    ApiOperation({ summary: doc.summary, description: describe(doc, isPublic) }),
    ...[...byStatus].map(([status, list]) => ApiResponse({ status, description: list.join(', '), schema: errorSchema(list) })),
    ...(doc.idempotent ? [ApiHeader({ name: 'Idempotency-Key', required: false, description: '8-128 characters' })] : []),
  ]
}

/** Authenticated endpoint: documents it and enforces the coarse permission (services re-check per record). */
export const Endpoint = (doc: EndpointDoc) => applyDecorators(
  SetMetadata(REQUIRED_PERMISSION, doc.permission),
  ApiBearerAuth(),
  ...apiDocs(doc, false),
)

export const PublicEndpoint = (doc: EndpointDoc) => applyDecorators(SetMetadata(IS_PUBLIC, true), ...apiDocs(doc, true))

export const RateLimit = (name: keyof AppConfig['rateLimits']) => Throttle({
  default: {
    ttl: 60_000,
    limit: (context: ExecutionContext) => (context.switchToHttp().getRequest().app.locals.config as AppConfig).rateLimits[name],
  },
})
