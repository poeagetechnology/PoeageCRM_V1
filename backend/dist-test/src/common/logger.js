"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactText = redactText;
exports.redact = redact;
exports.log = log;
exports.describeError = describeError;
const SENSITIVE_KEY = /(authorization|token|secret|password|api[-_]?key|cookie|email|phone|signature|body|transcript|notes|content)/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const API_KEY = /sk-[A-Za-z0-9_-]{8,}/g;
const LONG_DIGITS = /\+?\d[\d\s-]{7,}\d/g;
function redactText(value) {
    return value
        .replace(BEARER, 'Bearer [redacted]')
        .replace(API_KEY, '[redacted-key]')
        .replace(EMAIL, '[redacted-email]')
        .replace(LONG_DIGITS, '[redacted-number]');
}
function redact(value, depth = 0) {
    if (depth > 4)
        return '[truncated]';
    if (typeof value === 'string')
        return redactText(value);
    if (Array.isArray(value))
        return value.slice(0, 20).map((v) => redact(v, depth + 1));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1)]));
    }
    return value;
}
function log(level, message, fields = {}) {
    if (process.env.LOG_LEVEL === 'silent')
        return;
    const line = JSON.stringify({ time: new Date().toISOString(), level, message: redactText(message), ...redact(fields) });
    if (level === 'error')
        process.stderr.write(line + '\n');
    else
        process.stdout.write(line + '\n');
}
function describeError(error) {
    return redactText(error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 500);
}
//# sourceMappingURL=logger.js.map