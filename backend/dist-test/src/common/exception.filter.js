"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiExceptionFilter = void 0;
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const errors_1 = require("./errors");
const logger_1 = require("./logger");
const HTTP_CODE = {
    400: 'VALIDATION_ERROR',
    401: 'UNAUTHENTICATED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    413: 'PAYLOAD_TOO_LARGE',
    429: 'RATE_LIMITED',
};
/** Maps every failure to a stable code. Admin SDK errors and stack traces never reach clients. */
let ApiExceptionFilter = class ApiExceptionFilter {
    catch(exception, host) {
        const http = host.switchToHttp();
        const req = http.getRequest();
        const res = http.getResponse();
        let status = 500;
        let code = 'INTERNAL_ERROR';
        let message = 'Something went wrong. Please try again.';
        let details;
        if (exception instanceof errors_1.ApiError) {
            ;
            ({ status, code, message, details } = exception);
        }
        else if (exception instanceof throttler_1.ThrottlerException) {
            status = 429;
            code = 'RATE_LIMITED';
            message = 'Too many requests. Wait a moment and try again.';
        }
        else if (exception instanceof common_1.HttpException) {
            status = exception.getStatus();
            code = HTTP_CODE[status] ?? (status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR');
            message = status < 500 ? exception.message : message;
        }
        else {
            // body-parser errors carry a status and a type
            const parserError = exception;
            if (parserError?.type === 'entity.too.large') {
                status = 413;
                code = 'PAYLOAD_TOO_LARGE';
                message = 'The request body is too large.';
            }
            else if (parserError?.type === 'entity.parse.failed') {
                status = 400;
                code = 'VALIDATION_ERROR';
                message = 'The request body is not valid JSON.';
            }
        }
        if (status >= 500 && !(exception instanceof errors_1.ApiError)) {
            (0, logger_1.log)('error', 'request_failed', { requestId: req.requestId, route: req.route?.path, error: (0, logger_1.describeError)(exception) });
        }
        res.status(status).json({ error: { code, message, details, requestId: req.requestId } });
    }
};
exports.ApiExceptionFilter = ApiExceptionFilter;
exports.ApiExceptionFilter = ApiExceptionFilter = __decorate([
    (0, common_1.Catch)()
], ApiExceptionFilter);
//# sourceMappingURL=exception.filter.js.map