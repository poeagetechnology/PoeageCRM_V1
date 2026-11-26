export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  DUPLICATE_REVIEW_REQUIRED: 409,
  REVISION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  REQUEST_IN_PROGRESS: 409,
  INVALID_TRANSITION: 409,
  CONFLICT: 409,
  STALE_SUGGESTION: 409,
  APPROVAL_REQUIRED: 409,
  CONSENT_REQUIRED: 409,
  SUPPRESSED: 409,
  FEATURE_DISABLED: 403,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  PROVIDER_UNAVAILABLE: 503,
} as const

export type ErrorCode = keyof typeof ERROR_STATUS

export class ApiError extends Error {
  readonly status: number

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = ERROR_STATUS[code]
  }
}

export const notFound = (what = 'Record') => new ApiError('NOT_FOUND', `${what} not found.`)
export const forbidden = (message = 'You do not have permission to perform this action.') => new ApiError('FORBIDDEN', message)
export const invalid = (message: string, fields?: Record<string, string>) =>
  new ApiError('VALIDATION_ERROR', message, fields ? { fields } : undefined)
