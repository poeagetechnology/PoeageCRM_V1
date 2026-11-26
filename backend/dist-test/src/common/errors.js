"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.invalid = exports.forbidden = exports.notFound = exports.ApiError = exports.ERROR_STATUS = void 0;
exports.ERROR_STATUS = {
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
};
class ApiError extends Error {
    code;
    details;
    status;
    constructor(code, message, details) {
        super(message);
        this.code = code;
        this.details = details;
        this.name = 'ApiError';
        this.status = exports.ERROR_STATUS[code];
    }
}
exports.ApiError = ApiError;
const notFound = (what = 'Record') => new ApiError('NOT_FOUND', `${what} not found.`);
exports.notFound = notFound;
const forbidden = (message = 'You do not have permission to perform this action.') => new ApiError('FORBIDDEN', message);
exports.forbidden = forbidden;
const invalid = (message, fields) => new ApiError('VALIDATION_ERROR', message, fields ? { fields } : undefined);
exports.invalid = invalid;
//# sourceMappingURL=errors.js.map