"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BAND_LABELS = void 0;
exports.validateScoringConfig = validateScoringConfig;
exports.scoreBand = scoreBand;
exports.computeScore = computeScore;
const errors_1 = require("../common/errors");
const normalize_1 = require("../common/normalize");
const WEIGHT_KEYS = ['fit', 'intent', 'engagement', 'readiness', 'completeness'];
function validateScoringConfig(config) {
    const weights = WEIGHT_KEYS.map((k) => config.weights?.[k]);
    if (weights.some((w) => !Number.isInteger(w) || w < 0))
        throw (0, errors_1.invalid)('Score weights must be whole numbers of 0 or more.');
    const sum = weights.reduce((a, b) => a + b, 0);
    if (sum !== 100)
        throw (0, errors_1.invalid)(`Score weights must add up to 100 (currently ${sum}).`);
    if (!Number.isInteger(config.highPriorityThreshold) || config.highPriorityThreshold < 1 || config.highPriorityThreshold > 100) {
        throw (0, errors_1.invalid)('The high-priority threshold must be between 1 and 100.');
    }
}
function scoreBand(score) {
    if (score >= 80)
        return 'priority';
    if (score >= 60)
        return 'promising';
    if (score >= 40)
        return 'developing';
    return 'unqualified';
}
exports.BAND_LABELS = {
    priority: 'Priority', promising: 'Promising', developing: 'Developing', unqualified: 'Incomplete / unqualified',
};
const known = (value) => Boolean(value && value.trim() && (0, normalize_1.normalizeText)(value) !== 'unknown');
const matches = (value, targets) => Boolean(value) && targets.some((t) => (0, normalize_1.normalizeText)(t) === (0, normalize_1.normalizeText)(value));
function signals(lead, config) {
    const target = (value, targets, name) => ({
        met: matches(value, targets),
        share: 0.25,
        label: `${name} matches the target profile`,
        missing: !targets.length ? `Target ${name.toLowerCase()} list is not configured`
            : !value ? `${name} is unknown` : `${name} is outside the target profile`,
    });
    const q = lead.qualification ?? {};
    const intent = (key, share, label) => ({ met: lead.intentSignals.includes(key), share, label, missing: `No ${label.toLowerCase()} recorded` });
    const simple = (met, label, missing) => ({ met, share: 0.25, label, missing });
    return {
        fit: [
            target(lead.industry, config.fit.industries, 'Industry'),
            simple(Boolean(lead.company && lead.website), 'Company profile available', 'Company website is unknown'),
            target(lead.serviceInterest, config.fit.services, 'Service'),
            target(lead.region, config.fit.regions, 'Region'),
        ],
        intent: [
            intent('explicit_enquiry', 0.4, 'Explicit enquiry'),
            intent('demo_request', 0.3, 'Demo request'),
            intent('quote_request', 0.3, 'Quote request'),
        ],
        engagement: [
            simple(lead.engagement.replies > 0, 'Customer replied', 'No customer reply yet'),
            simple(lead.engagement.meetings > 0, 'Meeting held', 'No meeting recorded'),
            simple(lead.engagement.formCompletions > 0, 'Form completed', 'No form completion'),
            simple(lead.engagement.interactions >= 3, 'Three or more interactions', 'Fewer than three interactions'),
        ],
        readiness: [
            simple(known(q.decisionProcess), 'Decision process known', 'Decision process is unknown'),
            simple(known(q.timing), 'Timing known', 'Timing is unknown'),
            simple(known(q.budget), 'Budget or procurement path known', 'Budget is unknown'),
            simple(known(q.authority) || q.decisionMaker === true, 'Authority known', 'Decision-maker is unknown'),
        ],
        completeness: [
            simple(Boolean(lead.company), 'Company recorded', 'Company is missing'),
            simple(Boolean(lead.emailKey || lead.phoneKey), 'Valid contact method', 'No valid email or phone'),
            simple(Boolean(lead.contactRole), 'Contact role recorded', 'Contact role is missing'),
            simple(Boolean(lead.notes || q.need), 'Context recorded', 'No context or need recorded'),
        ],
    };
}
const LABELS = {
    fit: 'Customer fit', intent: 'Intent', engagement: 'Engagement', readiness: 'Readiness', completeness: 'Data completeness',
};
/**
 * Deterministic 0-100 score. The total is the half-up rounding of the exact sum;
 * component points use largest-remainder allocation so they always add up to it.
 */
function computeScore(lead, config) {
    const all = signals(lead, config);
    const exact = WEIGHT_KEYS.map((key) => {
        const fraction = all[key].reduce((sum, s) => sum + (s.met ? s.share : 0), 0);
        // Remove binary floating-point noise before rounding (0.3 + 0.4 etc).
        return Math.round(config.weights[key] * fraction * 1e6) / 1e6;
    });
    const total = Math.min(100, Math.round(exact.reduce((a, b) => a + b, 0)));
    const points = exact.map(Math.floor);
    let remainder = total - points.reduce((a, b) => a + b, 0);
    const order = exact.map((value, i) => [value - points[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [fraction, i] of order) {
        if (remainder <= 0)
            break;
        if (fraction > 0) {
            points[i]++;
            remainder--;
        }
    }
    const components = WEIGHT_KEYS.map((key, i) => ({
        key,
        label: LABELS[key],
        weight: config.weights[key],
        points: points[i],
        met: all[key].filter((s) => s.met).map((s) => s.label),
        missing: all[key].filter((s) => !s.met).map((s) => s.missing),
    }));
    return {
        total,
        band: scoreBand(total),
        version: `v${config.version}`,
        components,
        missingInformation: components.flatMap((c) => c.missing),
    };
}
//# sourceMappingURL=scoring.js.map