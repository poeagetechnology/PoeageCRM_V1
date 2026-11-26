"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PAGE_SIZE = exports.DEFAULT_PAGE_SIZE = void 0;
exports.encodeCursor = encodeCursor;
exports.decodeCursor = decodeCursor;
exports.applyCursor = applyCursor;
exports.compareDocs = compareDocs;
exports.pageQueries = pageQueries;
const firestore_1 = require("firebase-admin/firestore");
const errors_1 = require("./errors");
exports.DEFAULT_PAGE_SIZE = 25;
exports.MAX_PAGE_SIZE = 100;
function encodeCursor(sort, doc) {
    const raw = doc.get(sort.field);
    const cursor = {
        f: sort.field,
        d: sort.direction,
        id: doc.id,
        ...(raw instanceof firestore_1.Timestamp
            ? { t: 'ts', v: `${raw.seconds}.${raw.nanoseconds}` }
            : raw === null
                ? { t: 'null', v: null }
                : typeof raw === 'number'
                    ? { t: 'num', v: raw }
                    : { t: 'str', v: String(raw) }),
    };
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}
function decodeCursor(sort, encoded) {
    let cursor;
    try {
        cursor = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    }
    catch {
        throw (0, errors_1.invalid)('The cursor is not valid.');
    }
    if (cursor?.f !== sort.field || cursor.d !== sort.direction || typeof cursor.id !== 'string' || !cursor.id || cursor.id.includes('/')) {
        throw (0, errors_1.invalid)('The cursor does not belong to this sort order.');
    }
    if (cursor.t === 'ts') {
        const [seconds, nanos] = String(cursor.v).split('.').map(Number);
        if (!Number.isFinite(seconds) || !Number.isFinite(nanos))
            throw (0, errors_1.invalid)('The cursor is not valid.');
        return [new firestore_1.Timestamp(seconds, nanos), cursor.id];
    }
    return [cursor.v, cursor.id];
}
/** Stable order: sort field, then document ID as a tie-breaker. */
function applyCursor(query, sort, cursor) {
    let q = query.orderBy(sort.field, sort.direction).orderBy(firestore_1.FieldPath.documentId(), sort.direction);
    if (cursor)
        q = q.startAfter(...decodeCursor(sort, cursor));
    return q;
}
function rank(value) {
    // Mirrors Firestore's cross-type ordering for the types we sort on.
    if (value === null || value === undefined)
        return 0;
    if (typeof value === 'number')
        return 1;
    if (value instanceof firestore_1.Timestamp)
        return 2;
    return 3;
}
function compareDocs(sort, a, b) {
    const x = a.get(sort.field);
    const y = b.get(sort.field);
    let result = rank(x) - rank(y);
    if (!result) {
        if (x instanceof firestore_1.Timestamp)
            result = x.seconds - y.seconds || x.nanoseconds - y.nanoseconds;
        else if (typeof x === 'number')
            result = x - y;
        else if (typeof x === 'string')
            result = x < y ? -1 : x > y ? 1 : 0;
    }
    if (!result)
        result = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    return sort.direction === 'asc' ? result : -result;
}
/** Runs one or more scoped queries and merges them into a single stable page. */
async function pageQueries(queries, sort, cursor, pageSize) {
    const snapshots = await Promise.all(queries.map((q) => applyCursor(q, sort, cursor).limit(pageSize + 1).get()));
    const seen = new Map();
    for (const snap of snapshots)
        for (const doc of snap.docs)
            seen.set(doc.ref.path, doc);
    const docs = [...seen.values()].sort((a, b) => compareDocs(sort, a, b));
    const items = docs.slice(0, pageSize);
    return {
        items,
        nextCursor: docs.length > pageSize ? encodeCursor(sort, items[items.length - 1]) : null,
        pageSize,
    };
}
//# sourceMappingURL=pagination.js.map