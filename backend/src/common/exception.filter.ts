import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common'
import { ThrottlerException } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { isContention } from './contention'
import { ApiError, ErrorCode } from './errors'
import { describeError, log } from './logger'

export type RequestWithId = Request & { requestId?: string }

const HTTP_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
}

/** Maps every failure to a stable code. Admin SDK errors and stack traces never reach clients. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp()
    const req = http.getRequest<RequestWithId>()
    const res = http.getResponse<Response>()

    let status = 500
    let code: ErrorCode = 'INTERNAL_ERROR'
    let message = 'Something went wrong. Please try again.'
    let details: Record<string, unknown> | undefined

    if (exception instanceof ApiError) {
      ;({ status, code, message, details } = exception)
    } else if (isContention(exception)) {
      status = 409
      code = 'CONFLICT'
      message = 'This record was busy with another change. Please try again.'
      log('warn', 'transaction_contention', { requestId: req.requestId, route: req.route?.path, error: describeError(exception) })
    } else if (exception instanceof ThrottlerException) {
      status = 429
      code = 'RATE_LIMITED'
      message = 'Too many requests. Wait a moment and try again.'
    } else if (exception instanceof HttpException) {
      status = exception.getStatus()
      code = HTTP_CODE[status] ?? (status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR')
      message = status < 500 ? exception.message : message
    } else {
      // body-parser errors carry a status and a type
      const parserError = exception as { type?: string; status?: number }
      if (parserError?.type === 'entity.too.large') {
        status = 413
        code = 'PAYLOAD_TOO_LARGE'
        message = 'The request body is too large.'
      } else if (parserError?.type === 'entity.parse.failed') {
        status = 400
        code = 'VALIDATION_ERROR'
        message = 'The request body is not valid JSON.'
      }
    }

    if (status >= 500 && !(exception instanceof ApiError)) {
      log('error', 'request_failed', { requestId: req.requestId, route: req.route?.path, error: describeError(exception) })
    }

    res.status(status).json({ error: { code, message, details, requestId: req.requestId } })
  }
}
