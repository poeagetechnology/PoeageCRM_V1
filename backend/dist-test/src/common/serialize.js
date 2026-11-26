"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ts = void 0;
exports.serialize = serialize;
exports.toDate = toDate;
exports.parseDate = parseDate;
const firestore_1 = require("firebase-admin/firestore");
/** Firestore Timestamps leave the API as ISO-8601 strings. */
function serialize(value) {
    if (value instanceof firestore_1.Timestamp)
        return value.toDate().toISOString();
    if (value instanceof Date)
        return value.toISOString();
    if (Array.isArray(value))
        return value.map((v) => serialize(v));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, serialize(v)]));
    }
    return value;
}
const ts = (date) => firestore_1.Timestamp.fromDate(date);
exports.ts = ts;
function toDate(value) {
    if (!value)
        return null;
    if (value instanceof firestore_1.Timestamp)
        return value.toDate();
    if (value instanceof Date)
        return value;
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date;
}
function parseDate(value, field, errorFactory) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        throw errorFactory(`${field} must be a valid ISO-8601 date.`);
    return date;
}
//# sourceMappingURL=serialize.js.map