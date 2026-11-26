"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FOLLOW_UP_TYPES = exports.CALL_OUTCOMES = exports.LOGGABLE_ACTIVITY_TYPES = exports.ACTIVITY_TYPES = exports.INTENT_SIGNALS = exports.CONSENT_STATUSES = exports.CHANNELS = exports.SOURCE_TYPES = exports.PRIORITIES = exports.LOSS_REASONS = exports.isOpenStage = exports.OPEN_STAGES = exports.STAGES = void 0;
exports.STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost', 'nurture'];
exports.OPEN_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'nurture'];
const isOpenStage = (stage) => exports.OPEN_STAGES.includes(stage);
exports.isOpenStage = isOpenStage;
exports.LOSS_REASONS = ['no_response', 'budget', 'timing', 'competitor', 'not_a_fit', 'invalid_enquiry'];
exports.PRIORITIES = ['low', 'medium', 'high'];
exports.SOURCE_TYPES = ['manual', 'website', 'referral', 'event', 'import', 'partner', 'ad_campaign'];
exports.CHANNELS = ['email', 'phone', 'whatsapp'];
exports.CONSENT_STATUSES = ['unknown', 'granted', 'opted_out'];
exports.INTENT_SIGNALS = ['explicit_enquiry', 'demo_request', 'quote_request'];
exports.ACTIVITY_TYPES = [
    'created', 'assigned', 'claimed', 'stage_changed', 'reopened', 'field_updated', 'note',
    'call', 'email', 'meeting', 'whatsapp', 'reply', 'intake', 'score_changed',
    'follow_up_created', 'follow_up_rescheduled', 'follow_up_completed', 'follow_up_cancelled',
    'archived', 'restored', 'merged', 'duplicate_detected', 'duplicate_resolved',
    'conversion_requested', 'conversion_decided', 'converted',
    'consent_changed', 'sla_breached', 'automation',
    'research_requested', 'research_reviewed', 'draft_created', 'draft_approved', 'message_sent',
];
/** Activity types a person can log by hand. */
exports.LOGGABLE_ACTIVITY_TYPES = ['note', 'call', 'email', 'meeting', 'whatsapp', 'reply'];
exports.CALL_OUTCOMES = ['answered', 'no_answer', 'voicemail', 'wrong_number'];
exports.FOLLOW_UP_TYPES = [
    'call', 'email', 'whatsapp', 'meeting', 'task', 'first_response', 'proposal', 'review', 'onboarding',
];
//# sourceMappingURL=lead.types.js.map