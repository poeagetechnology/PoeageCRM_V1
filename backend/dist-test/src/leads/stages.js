"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QUALIFICATION_REQUIRED = exports.REOPEN_TARGETS = exports.SKIP_TRANSITIONS = exports.NORMAL_TRANSITIONS = exports.FUNNEL = void 0;
exports.allowedTargets = allowedTargets;
exports.assertTransition = assertTransition;
exports.missingStageRequirements = missingStageRequirements;
exports.assertStageRequirements = assertStageRequirements;
const errors_1 = require("../common/errors");
const lead_types_1 = require("./lead.types");
exports.FUNNEL = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won'];
/** Ordinary moves, available to anyone who may change the stage. */
exports.NORMAL_TRANSITIONS = {
    new: ['contacted', 'nurture', 'lost'],
    contacted: ['qualified', 'nurture', 'lost'],
    qualified: ['contacted', 'proposal', 'nurture', 'lost'],
    proposal: ['qualified', 'negotiation', 'won', 'nurture', 'lost'],
    negotiation: ['proposal', 'won', 'nurture', 'lost'],
    nurture: ['contacted', 'qualified', 'lost'],
    won: [],
    lost: [],
};
/** Documented forward skips; require the lead.transition.skip permission. */
exports.SKIP_TRANSITIONS = {
    new: ['qualified', 'proposal', 'negotiation', 'won'],
    contacted: ['proposal', 'negotiation', 'won'],
    qualified: ['negotiation', 'won'],
    proposal: [],
    negotiation: [],
    nurture: ['proposal', 'negotiation', 'won'],
    won: [],
    lost: [],
};
/** A Lost lead only comes back through an explicit reopen. */
exports.REOPEN_TARGETS = ['new', 'contacted', 'qualified', 'nurture'];
function allowedTargets(from, canSkip) {
    return [...exports.NORMAL_TRANSITIONS[from], ...(canSkip ? exports.SKIP_TRANSITIONS[from] : [])];
}
function assertTransition(from, to, canSkip) {
    if (from === to)
        throw new errors_1.ApiError('INVALID_TRANSITION', `The lead is already in the ${to} stage.`);
    if (from === 'lost')
        throw new errors_1.ApiError('INVALID_TRANSITION', 'Reopen this lost lead before changing its stage.');
    if (from === 'won')
        throw new errors_1.ApiError('INVALID_TRANSITION', 'A Won lead records an agreement and cannot move to another stage.');
    if (exports.NORMAL_TRANSITIONS[from].includes(to))
        return { skipped: false };
    if (exports.SKIP_TRANSITIONS[from].includes(to)) {
        if (canSkip)
            return { skipped: true };
        throw new errors_1.ApiError('FORBIDDEN', `Skipping from ${from} to ${to} requires additional permission.`);
    }
    throw new errors_1.ApiError('INVALID_TRANSITION', `A lead cannot move from ${from} to ${to}.`);
}
const filled = (value) => typeof value === 'string' && value.trim().length > 0;
exports.QUALIFICATION_REQUIRED = ['need', 'fit', 'authority', 'budget', 'timing', 'nextStep'];
/** Information each target stage must capture. "unknown" is a valid answer; blanks are not. */
function missingStageRequirements(to, evidence) {
    const missing = {};
    if (to === 'contacted' && !evidence.hasContactAttempt) {
        missing.contactAttempt = 'Record the contact attempt and its outcome.';
    }
    if (to === 'qualified') {
        for (const key of exports.QUALIFICATION_REQUIRED) {
            const value = evidence.qualification[key];
            if (!filled(value))
                missing[`qualification.${key}`] = `Answer "${key}" (write "unknown" if it is not known).`;
            else if ((key === 'need' || key === 'fit') && String(value).trim().toLowerCase() === 'unknown') {
                missing[`qualification.${key}`] = `A qualified lead needs an understood ${key}.`;
            }
        }
    }
    if (to === 'proposal' && !filled(evidence.proposal?.summary)) {
        missing['proposal.summary'] = 'Record the offer that was shared.';
    }
    if (to === 'negotiation') {
        if (!filled(evidence.negotiation?.objections))
            missing['negotiation.objections'] = 'Record objections (write "none" if there are none).';
        if (!filled(evidence.negotiation?.decisionDate) && !filled(evidence.negotiation?.commitment)) {
            missing['negotiation.decisionDate'] = 'Record a decision date or a commitment.';
        }
    }
    if (to === 'lost' && !(evidence.lossReason && lead_types_1.LOSS_REASONS.includes(evidence.lossReason))) {
        missing.lossReason = 'Choose why the lead was lost.';
    }
    if (to === 'proposal' && !evidence.hasNextAction) {
        missing.followUp = 'Schedule the proposal follow-up.';
    }
    else if (['contacted', 'qualified', 'negotiation', 'nurture'].includes(to)
        && !evidence.hasNextAction && !filled(evidence.noFollowUpReason)) {
        missing.followUp = 'Schedule a next action or explain why none is needed.';
    }
    return missing;
}
function assertStageRequirements(to, evidence) {
    const missing = missingStageRequirements(to, evidence);
    if (Object.keys(missing).length)
        throw (0, errors_1.invalid)(`More information is needed to move to ${to}.`, missing);
}
//# sourceMappingURL=stages.js.map