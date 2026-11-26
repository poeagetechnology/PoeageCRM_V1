"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.newJob = newJob;
exports.enqueueJob = enqueueJob;
exports.emitEvent = emitEvent;
const node_crypto_1 = require("node:crypto");
const serialize_1 = require("../common/serialize");
const job_types_1 = require("./job.types");
const set = (writer, ref, data) => writer.set(ref, data);
function newJob(workspaceId, kind, payload, dueAt, now) {
    return {
        workspaceId, kind, payload,
        state: 'pending',
        dueAt: (0, serialize_1.ts)(dueAt),
        attempts: 0,
        maxAttempts: job_types_1.MAX_ATTEMPTS,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: null,
        createdAt: (0, serialize_1.ts)(now),
        updatedAt: (0, serialize_1.ts)(now),
        finishedAt: null,
    };
}
/** Writes a job in the caller's transaction or batch. A fixed ID replaces any earlier schedule. */
function enqueueJob(writer, store, workspaceId, kind, payload, options) {
    const id = options.id ?? (0, node_crypto_1.randomUUID)();
    set(writer, store.doc(workspaceId, 'leadJobs', id), newJob(workspaceId, kind, payload, options.dueAt ?? options.now, options.now));
    return id;
}
/** Transactional outbox: the event commits atomically with the change that caused it. */
function emitEvent(writer, store, workspaceId, input, now) {
    const event = {
        id: input.id ?? (0, node_crypto_1.randomUUID)(),
        type: input.type,
        version: 1,
        workspaceId,
        leadId: input.leadId,
        occurredAt: now.toISOString(),
        origin: input.origin,
        before: input.before ?? null,
        after: input.after ?? null,
    };
    enqueueJob(writer, store, workspaceId, 'event', { event }, { now, id: `event-${event.id}` });
    return event;
}
//# sourceMappingURL=enqueue.js.map