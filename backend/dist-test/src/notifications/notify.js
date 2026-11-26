"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NOTIFICATION_KINDS = void 0;
exports.writeNotification = writeNotification;
const hash_1 = require("../common/hash");
const serialize_1 = require("../common/serialize");
exports.NOTIFICATION_KINDS = [
    'assignment', 'follow_up_due', 'follow_up_overdue', 'stage_change', 'automation_failure', 'automation',
    'sla_breach', 'duplicate', 'conversion_requested', 'conversion_decided', 'research_ready', 'delivery_problem',
];
/**
 * In-app notification. The ID derives from the recipient and the causing event, so
 * replaying that event cannot notify twice.
 */
function writeNotification(writer, store, workspaceId, userId, input, dedupeKey, now) {
    const id = (0, hash_1.stableId)(userId, dedupeKey);
    writer.set(store.doc(workspaceId, 'leadNotifications', id), {
        workspaceId, userId,
        kind: input.kind,
        title: input.title.slice(0, 150),
        body: input.body.slice(0, 500),
        leadId: input.leadId ?? null,
        dedupeKey,
        createdAt: (0, serialize_1.ts)(now),
    }, { merge: true });
}
//# sourceMappingURL=notify.js.map