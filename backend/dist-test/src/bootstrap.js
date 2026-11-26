"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IMPORT_BODY_LIMIT = exports.API_PREFIX = void 0;
exports.validationPipe = validationPipe;
exports.openApiDocument = openApiDocument;
exports.createApp = createApp;
require("reflect-metadata");
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const swagger_1 = require("@nestjs/swagger");
const express_1 = require("express");
const helmet_1 = __importDefault(require("helmet"));
const api_module_1 = require("./api.module");
const errors_1 = require("./common/errors");
const logger_1 = require("./common/logger");
const store_1 = require("./data/store");
exports.API_PREFIX = 'api/v1';
const BODY_LIMIT = '100kb';
exports.IMPORT_BODY_LIMIT = '3mb';
const keepRawBody = (req, _res, buffer) => {
    ;
    req.rawBody = Buffer.from(buffer);
};
function fieldErrors(errors, prefix = '') {
    const out = {};
    for (const error of errors) {
        const path = prefix ? `${prefix}.${error.property}` : error.property;
        if (error.constraints)
            out[path] = Object.values(error.constraints)[0];
        if (error.children?.length)
            Object.assign(out, fieldErrors(error.children, path));
    }
    return out;
}
function validationPipe() {
    return new common_1.ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        forbidUnknownValues: true,
        transform: true,
        exceptionFactory: (errors) => new errors_1.ApiError('VALIDATION_ERROR', 'Check the highlighted fields.', { fields: fieldErrors(errors) }),
    });
}
function openApiDocument(app) {
    return swagger_1.SwaggerModule.createDocument(app, new swagger_1.DocumentBuilder()
        .setTitle('PoeageCRM Lead Automation API')
        .setDescription([
        'Protected requests use `Authorization: Bearer <Firebase ID token>`.',
        '`X-Workspace-Id` is only a selection request: access is granted by the server-side membership record.',
        'Errors: `{ error: { code, message, details?, requestId } }`. Timestamps are ISO-8601 strings.',
    ].join('\n\n'))
        .setVersion('1.0.0')
        .addBearerAuth()
        .build());
}
async function createApp(config, clock) {
    const app = await core_1.NestFactory.create(api_module_1.ApiModule.register(config, clock), {
        bodyParser: false,
        logger: process.env.LOG_LEVEL === 'silent' ? false : ['error', 'warn'],
    });
    const express = app.getHttpAdapter().getInstance();
    express.locals.config = config;
    if (config.trustProxy)
        express.set('trust proxy', 1);
    express.disable('x-powered-by');
    app.use((req, res, next) => {
        const started = Date.now();
        const incoming = String(req.headers['x-request-id'] ?? '');
        req.requestId = /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : (0, node_crypto_1.randomUUID)();
        res.setHeader('x-request-id', req.requestId);
        res.on('finish', () => {
            // Route templates only: paths and bodies can contain identifiers or contact details.
            const actor = req.actor;
            (0, logger_1.log)('info', 'request', {
                requestId: req.requestId, method: req.method, route: req.route?.path ?? 'unmatched', status: res.statusCode,
                ms: Date.now() - started, uid: actor?.uid, workspaceId: actor?.workspaceId,
            });
        });
        next();
    });
    app.use((0, helmet_1.default)({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
    app.use(`/${exports.API_PREFIX}/imports`, (0, express_1.json)({ limit: exports.IMPORT_BODY_LIMIT, verify: keepRawBody }));
    app.use((0, express_1.json)({ limit: BODY_LIMIT, verify: keepRawBody }));
    app.use((error, req, res, next) => {
        const parser = error;
        if (!parser?.type)
            return next(error);
        const tooLarge = parser.type === 'entity.too.large';
        res.status(tooLarge ? 413 : 400).json({
            error: {
                code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
                message: tooLarge ? 'The request body is too large.' : 'The request body is not valid JSON.',
                requestId: req.requestId,
            },
        });
    });
    const store = app.get(store_1.Store);
    app.enableCors((req, callback) => {
        const origin = String(req.headers.origin ?? '');
        const base = {
            allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Workspace-Id', 'X-Request-Id'],
            exposedHeaders: ['x-request-id', 'Content-Disposition'],
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            maxAge: 600,
        };
        if (config.corsOrigins.includes(origin))
            return callback(null, { ...base, origin });
        // A website form may be embedded on the extra origins its own configuration lists.
        const form = new RegExp(`^/${exports.API_PREFIX}/intake/forms/([^/?]+)`).exec(req.originalUrl || req.url);
        if (!origin || !form)
            return callback(null, { ...base, origin: false });
        store.global('leadIntakeForms').doc((0, store_1.safeId)(form[1])).get()
            .then((snap) => {
            const allowed = snap.get('allowedOrigins') ?? [];
            callback(null, { ...base, origin: allowed.includes(origin) ? origin : false });
        })
            .catch((error) => {
            (0, logger_1.log)('error', 'cors_lookup_failed', { error: (0, logger_1.describeError)(error) });
            callback(null, { ...base, origin: false });
        });
    });
    app.setGlobalPrefix(exports.API_PREFIX, { exclude: [{ path: 'favicon.ico', method: common_1.RequestMethod.GET }] });
    app.useGlobalPipes(validationPipe());
    swagger_1.SwaggerModule.setup(`${exports.API_PREFIX}/docs`, app, () => openApiDocument(app), { jsonDocumentUrl: `${exports.API_PREFIX}/openapi.json` });
    app.enableShutdownHooks();
    return app;
}
//# sourceMappingURL=bootstrap.js.map