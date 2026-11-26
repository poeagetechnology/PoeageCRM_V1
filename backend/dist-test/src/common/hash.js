"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.newSecret = exports.hmac = exports.stableId = exports.sha256 = void 0;
exports.safeEqual = safeEqual;
exports.canonicalJson = canonicalJson;
const node_crypto_1 = require("node:crypto");
const sha256 = (value) => (0, node_crypto_1.createHash)('sha256').update(value).digest('hex');
exports.sha256 = sha256;
/** Stable document ID from its parts. Parts are length-prefixed so they cannot collide by concatenation. */
const stableId = (...parts) => (0, exports.sha256)(parts.map((p) => `${String(p).length}:${p}`).join('|')).slice(0, 40);
exports.stableId = stableId;
const hmac = (secret, value) => (0, node_crypto_1.createHmac)('sha256', secret).update(value).digest('hex');
exports.hmac = hmac;
function safeEqual(a, b) {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && (0, node_crypto_1.timingSafeEqual)(left, right);
}
const newSecret = () => (0, node_crypto_1.randomBytes)(32).toString('base64url');
exports.newSecret = newSecret;
/** JSON with sorted keys, so semantically equal payloads hash identically. */
function canonicalJson(value) {
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(',')}]`;
    const entries = Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}
//# sourceMappingURL=hash.js.map