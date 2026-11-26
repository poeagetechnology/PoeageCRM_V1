"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RateLimit = exports.PublicEndpoint = exports.Endpoint = exports.CurrentActor = exports.REQUIRED_PERMISSION = exports.IS_PUBLIC = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const errors_1 = require("../common/errors");
exports.IS_PUBLIC = 'isPublic';
exports.REQUIRED_PERMISSION = 'requiredPermission';
exports.CurrentActor = (0, common_1.createParamDecorator)((_, context) => context.switchToHttp().getRequest().actor);
const errorSchema = (codes) => ({
    type: 'object',
    properties: {
        error: {
            type: 'object',
            properties: {
                code: { type: 'string', enum: codes },
                message: { type: 'string' },
                details: { type: 'object' },
                requestId: { type: 'string' },
            },
            required: ['code', 'message'],
        },
    },
});
function describe(doc, isPublic) {
    const lines = [
        isPublic ? 'Access: public (no sign-in).' : `Permission: ${doc.permission ?? 'any workspace member'}.`,
        doc.scope ? `Scope: ${doc.scope}` : '',
        doc.cursor ? `Pagination: cursor; ordered by ${doc.cursor}, then document ID. Returns {items, nextCursor, pageSize}.` : '',
        doc.idempotent ? 'Retries: send Idempotency-Key. The same key and body return the first response; a different body returns IDEMPOTENCY_CONFLICT.' : '',
        doc.response ? `Response: ${doc.response}` : '',
    ];
    return lines.filter(Boolean).join('\n\n');
}
function apiDocs(doc, isPublic) {
    const codes = new Set([...(doc.errors ?? []), 'VALIDATION_ERROR', 'RATE_LIMITED']);
    if (!isPublic)
        for (const c of ['UNAUTHENTICATED', 'FORBIDDEN'])
            codes.add(c);
    const byStatus = new Map();
    for (const code of codes)
        byStatus.set(errors_1.ERROR_STATUS[code], [...(byStatus.get(errors_1.ERROR_STATUS[code]) ?? []), code]);
    return [
        (0, swagger_1.ApiOperation)({ summary: doc.summary, description: describe(doc, isPublic) }),
        ...[...byStatus].map(([status, list]) => (0, swagger_1.ApiResponse)({ status, description: list.join(', '), schema: errorSchema(list) })),
        ...(doc.idempotent ? [(0, swagger_1.ApiHeader)({ name: 'Idempotency-Key', required: false, description: '8-128 characters' })] : []),
    ];
}
/** Authenticated endpoint: documents it and enforces the coarse permission (services re-check per record). */
const Endpoint = (doc) => (0, common_1.applyDecorators)((0, common_1.SetMetadata)(exports.REQUIRED_PERMISSION, doc.permission), (0, swagger_1.ApiBearerAuth)(), ...apiDocs(doc, false));
exports.Endpoint = Endpoint;
const PublicEndpoint = (doc) => (0, common_1.applyDecorators)((0, common_1.SetMetadata)(exports.IS_PUBLIC, true), ...apiDocs(doc, true));
exports.PublicEndpoint = PublicEndpoint;
const RateLimit = (name) => (0, throttler_1.Throttle)({
    default: {
        ttl: 60_000,
        limit: (context) => context.switchToHttp().getRequest().app.locals.config.rateLimits[name],
    },
});
exports.RateLimit = RateLimit;
//# sourceMappingURL=decorators.js.map