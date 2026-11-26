import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { RequestMethod, ValidationError, ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { NestExpressApplication } from '@nestjs/platform-express'
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger'
import { json, NextFunction, Request, Response } from 'express'
import helmet from 'helmet'
import { ApiModule } from './api.module'
import { Clock } from './common/clock'
import { ApiError } from './common/errors'
import { RequestWithId } from './common/exception.filter'
import { describeError, log } from './common/logger'
import { AppConfig } from './config/config'
import { safeId, Store } from './data/store'

export const API_PREFIX = 'api/v1'
const BODY_LIMIT = '100kb'
export const IMPORT_BODY_LIMIT = '3mb'

export type RawBodyRequest = Request & { rawBody?: Buffer }
const keepRawBody = (req: Request, _res: Response, buffer: Buffer) => {
  ;(req as RawBodyRequest).rawBody = Buffer.from(buffer)
}

function fieldErrors(errors: ValidationError[], prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const error of errors) {
    const path = prefix ? `${prefix}.${error.property}` : error.property
    if (error.constraints) out[path] = Object.values(error.constraints)[0]
    if (error.children?.length) Object.assign(out, fieldErrors(error.children, path))
  }
  return out
}

export function validationPipe() {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    exceptionFactory: (errors) => new ApiError('VALIDATION_ERROR', 'Check the highlighted fields.', { fields: fieldErrors(errors) }),
  })
}

export function openApiDocument(app: NestExpressApplication): OpenAPIObject {
  return SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('PoeageCRM Lead Automation API')
    .setDescription([
      'Protected requests use `Authorization: Bearer <Firebase ID token>`.',
      '`X-Workspace-Id` is only a selection request: access is granted by the server-side membership record.',
      'Errors: `{ error: { code, message, details?, requestId } }`. Timestamps are ISO-8601 strings.',
    ].join('\n\n'))
    .setVersion('1.0.0')
    .addBearerAuth()
    .build())
}

export async function createApp(config: AppConfig, clock?: Clock): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(ApiModule.register(config, clock), {
    bodyParser: false,
    logger: process.env.LOG_LEVEL === 'silent' ? false : ['error', 'warn'],
  })
  const express = app.getHttpAdapter().getInstance()
  express.locals.config = config
  if (config.trustProxy) express.set('trust proxy', 1)
  express.disable('x-powered-by')

  app.use((req: RequestWithId, res: Response, next: NextFunction) => {
    const started = Date.now()
    const incoming = String(req.headers['x-request-id'] ?? '')
    req.requestId = /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID()
    res.setHeader('x-request-id', req.requestId)
    res.on('finish', () => {
      // Route templates only: paths and bodies can contain identifiers or contact details.
      const actor = (req as any).actor
      log('info', 'request', {
        requestId: req.requestId, method: req.method, route: req.route?.path ?? 'unmatched', status: res.statusCode,
        ms: Date.now() - started, uid: actor?.uid, workspaceId: actor?.workspaceId,
      })
    })
    next()
  })
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(`/${API_PREFIX}/imports`, json({ limit: IMPORT_BODY_LIMIT, verify: keepRawBody }))
  app.use(json({ limit: BODY_LIMIT, verify: keepRawBody }))
  app.use((error: unknown, req: RequestWithId, res: Response, next: NextFunction) => {
    const parser = error as { type?: string }
    if (!parser?.type) return next(error)
    const tooLarge = parser.type === 'entity.too.large'
    res.status(tooLarge ? 413 : 400).json({
      error: {
        code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
        message: tooLarge ? 'The request body is too large.' : 'The request body is not valid JSON.',
        requestId: req.requestId,
      },
    })
  })

  const store = app.get(Store)
  app.enableCors((req: Request, callback: (error: Error | null, options: object) => void) => {
    const origin = String(req.headers.origin ?? '')
    const base = {
      allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Workspace-Id', 'X-Request-Id'],
      exposedHeaders: ['x-request-id', 'Content-Disposition'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }
    if (config.corsOrigins.includes(origin)) return callback(null, { ...base, origin })
    // A website form may be embedded on the extra origins its own configuration lists.
    const form = new RegExp(`^/${API_PREFIX}/intake/forms/([^/?]+)`).exec(req.originalUrl || req.url)
    if (!origin || !form) return callback(null, { ...base, origin: false })
    store.global('leadIntakeForms').doc(safeId(form[1])).get()
      .then((snap) => {
        const allowed = (snap.get('allowedOrigins') as string[] | undefined) ?? []
        callback(null, { ...base, origin: allowed.includes(origin) ? origin : false })
      })
      .catch((error) => {
        log('error', 'cors_lookup_failed', { error: describeError(error) })
        callback(null, { ...base, origin: false })
      })
  })

  app.setGlobalPrefix(API_PREFIX, { exclude: [{ path: 'favicon.ico', method: RequestMethod.GET }] })
  app.useGlobalPipes(validationPipe())
  SwaggerModule.setup(`${API_PREFIX}/docs`, app, () => openApiDocument(app), { jsonDocumentUrl: `${API_PREFIX}/openapi.json` })
  app.enableShutdownHooks()
  return app
}
