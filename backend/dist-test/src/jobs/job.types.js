"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ATTEMPTS = exports.JOB_KINDS = exports.EVENT_TYPES = void 0;
exports.EVENT_TYPES = [
    'lead.created', 'lead.assigned', 'lead.status_changed', 'lead.follow_up_due', 'lead.inactive',
    'lead.converted', 'lead.duplicate_detected', 'lead.score_threshold_crossed', 'lead.sla_expired',
    'lead.follow_up_overdue', 'lead.conversion_requested', 'lead.customer_replied', 'lead.opted_out',
];
exports.JOB_KINDS = [
    'event', 'rule_run', 'rule_action', 'follow_up_due', 'follow_up_overdue', 'sla_check', 'inactivity_check',
    'merge_batch', 'import_commit', 'delivery_send', 'bulk_run', 'sequence_step', 'scheduled_research',
    'rescore', 'digest',
];
exports.MAX_ATTEMPTS = 5;
//# sourceMappingURL=job.types.js.map