"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isContactAttempt = exports.pairKey = exports.DAY_MS = void 0;
exports.readLead = readLead;
exports.readLeadForWrite = readLeadForWrite;
exports.assertWritable = assertWritable;
exports.assertNotArchived = assertNotArchived;
exports.assertRevision = assertRevision;
exports.writeActivity = writeActivity;
exports.matchKeyRefs = matchKeyRefs;
exports.writeMatchKeys = writeMatchKeys;
exports.findDuplicatesInTx = findDuplicatesInTx;
exports.writeDuplicateReviews = writeDuplicateReviews;
exports.emptyConsent = emptyConsent;
exports.consentSummary = consentSummary;
exports.derivedKeys = derivedKeys;
exports.scoreChanges = scoreChanges;
exports.writeLeadUpdate = writeLeadUpdate;
exports.writeAssignment = writeAssignment;
exports.readPendingFollowUps = readPendingFollowUps;
exports.nextFollowUp = nextFollowUp;
exports.scheduleFollowUpJobs = scheduleFollowUpJobs;
exports.createFollowUp = createFollowUp;
exports.cancelFollowUps = cancelFollowUps;
exports.scheduleInactivity = scheduleInactivity;
exports.firstResponseDue = firstResponseDue;
exports.contactEffects = contactEffects;
// Transaction helpers shared by the API and the worker. Firestore requires every
// read in a transaction to happen before the first write, so helpers are split
// into "read" and "write" functions.
const firestore_1 = require("firebase-admin/firestore");
const calendar_1 = require("../common/calendar");
const errors_1 = require("../common/errors");
const hash_1 = require("../common/hash");
const normalize_1 = require("../common/normalize");
const serialize_1 = require("../common/serialize");
const enqueue_1 = require("../jobs/enqueue");
const lead_types_1 = require("./lead.types");
const scoring_1 = require("./scoring");
exports.DAY_MS = 86_400_000;
async function readLead(tx, store, workspaceId, leadId) {
    const snap = await tx.get(store.doc(workspaceId, 'leads', leadId));
    const data = snap.data();
    if (!data || data.workspaceId !== workspaceId)
        throw (0, errors_1.notFound)('Lead');
    return { id: snap.id, ...data };
}
/** Loads a lead for a change: record-level authorization, merge state and optimistic revision. */
async function readLeadForWrite(tx, store, actor, leadId, permission, expectedRevision) {
    const lead = await readLead(tx, store, actor.workspaceId, leadId);
    actor.authorize(permission, lead);
    assertWritable(lead);
    assertRevision(lead, expectedRevision);
    return lead;
}
function assertWritable(lead) {
    if (lead.mergedIntoId) {
        throw new errors_1.ApiError('CONFLICT', 'This lead was merged into another record.', { mergedIntoId: lead.mergedIntoId });
    }
}
function assertNotArchived(lead) {
    if (lead.archived)
        throw new errors_1.ApiError('CONFLICT', 'Restore this archived lead before changing it.');
}
function assertRevision(lead, expected) {
    if (expected !== undefined && expected !== lead.revision) {
        throw new errors_1.ApiError('REVISION_CONFLICT', 'This lead was changed by someone else. Reload to see the latest version.', {
            currentRevision: lead.revision,
        });
    }
}
function writeActivity(writer, ctx, workspaceId, leadId, actor, type, summary, payload = {}, at = ctx.now, id) {
    const col = ctx.store.col(workspaceId, 'leadActivities');
    writer.set(id ? col.doc(id) : col.doc(), {
        workspaceId, leadId, type, actor, summary: summary.slice(0, 500), payload,
        at: (0, serialize_1.ts)(at),
        createdAt: (0, serialize_1.ts)(ctx.now),
    });
}
function matchKeyRefs(store, workspaceId, keys) {
    const out = [];
    if (keys.emailKey)
        out.push({ type: 'email', value: keys.emailKey, ref: store.doc(workspaceId, 'leadMatchKeys', (0, hash_1.stableId)('email', keys.emailKey)) });
    if (keys.phoneKey)
        out.push({ type: 'phone', value: keys.phoneKey, ref: store.doc(workspaceId, 'leadMatchKeys', (0, hash_1.stableId)('phone', keys.phoneKey)) });
    return out;
}
function writeMatchKeys(writer, store, workspaceId, leadId, before, after) {
    const next = matchKeyRefs(store, workspaceId, after);
    for (const old of matchKeyRefs(store, workspaceId, before)) {
        if (!next.some((n) => n.ref.path === old.ref.path)) {
            ;
            writer.set(old.ref, { leadIds: firestore_1.FieldValue.arrayRemove(leadId) }, { merge: true });
        }
    }
    for (const key of next) {
        ;
        writer.set(key.ref, { workspaceId, type: key.type, leadIds: firestore_1.FieldValue.arrayUnion(leadId) }, { merge: true });
    }
}
const pairKey = (a, b) => (0, hash_1.stableId)(...[a, b].sort());
exports.pairKey = pairKey;
/** Exact normalized email/phone matches, excluding merged records and dismissed pairs. */
async function findDuplicatesInTx(tx, store, workspaceId, keys, selfId) {
    const refs = matchKeyRefs(store, workspaceId, keys);
    const matches = new Map();
    for (const key of refs) {
        const snap = await tx.get(key.ref);
        for (const id of snap.get('leadIds') ?? []) {
            if (id === selfId)
                continue;
            if (!matches.has(id))
                matches.set(id, new Set());
            matches.get(id).add(key.type);
        }
    }
    const out = [];
    for (const [id, types] of [...matches].slice(0, 20)) {
        const snap = await tx.get(store.doc(workspaceId, 'leads', id));
        const data = snap.data();
        if (!data || data.mergedIntoId)
            continue;
        if (selfId) {
            const review = await tx.get(store.doc(workspaceId, 'leadDuplicates', (0, exports.pairKey)(selfId, id)));
            if (review.get('status') === 'dismissed')
                continue;
        }
        out.push({ lead: { id, ...data }, matchedOn: [...types] });
    }
    return out;
}
/** Records candidates for human review. Nothing is ever merged automatically. */
function writeDuplicateReviews(writer, ctx, workspaceId, leadId, candidates, origin) {
    for (const candidate of candidates) {
        const key = (0, exports.pairKey)(leadId, candidate.id);
        writer.set(ctx.store.doc(workspaceId, 'leadDuplicates', key), {
            workspaceId,
            leadIds: [leadId, candidate.id].sort(),
            matchedOn: candidate.matchedOn,
            kind: candidate.matchedOn.includes('fuzzy_company') ? 'fuzzy' : 'exact',
            status: 'pending',
            detectedAt: (0, serialize_1.ts)(ctx.now),
            decidedBy: null,
            decidedAt: null,
            reason: null,
        });
    }
    if (candidates.length) {
        writeActivity(writer, ctx, workspaceId, leadId, { type: 'system', id: null, name: 'System' }, 'duplicate_detected', `Possible duplicate of ${candidates.length} record(s) flagged for review`, { candidateIds: candidates.map((c) => c.id) });
        (0, enqueue_1.emitEvent)(writer, ctx.store, workspaceId, {
            type: 'lead.duplicate_detected', leadId, origin,
            after: { candidateIds: candidates.map((c) => c.id) },
        }, ctx.now);
    }
}
function emptyConsent() {
    return Object.fromEntries(lead_types_1.CHANNELS.map((c) => [c, { status: 'unknown', source: null, updatedAt: null }]));
}
function consentSummary(consent, preferred) {
    if (preferred)
        return consent[preferred].status;
    const statuses = lead_types_1.CHANNELS.map((c) => consent[c].status);
    if (statuses.every((s) => s === 'opted_out'))
        return 'opted_out';
    return statuses.includes('granted') ? 'granted' : 'unknown';
}
/** Derived lookup fields. Call whenever name, company, email or phone change. */
function derivedKeys(values, countryCode) {
    return {
        emailKey: (0, normalize_1.normalizeEmail)(values.email),
        phoneKey: (0, normalize_1.normalizePhone)(values.phone, countryCode),
        nameKey: (0, normalize_1.normalizeText)(values.name),
        companyKey: (0, normalize_1.normalizeCompany)(values.company),
        searchPrefixes: (0, normalize_1.searchPrefixes)(values.name, values.company),
    };
}
/** Recomputes the score and reports a crossing of the high-priority threshold. */
function scoreChanges(previousScore, lead, settings) {
    const breakdown = (0, scoring_1.computeScore)(lead, settings.scoring);
    const threshold = settings.scoring.highPriorityThreshold;
    return {
        changes: { score: breakdown.total, scoreVersion: breakdown.version, scoreBreakdown: breakdown },
        crossed: (previousScore ?? 0) < threshold && breakdown.total >= threshold,
    };
}
/** Applies changes to a lead: rescoring, revision bump and threshold event in one place. */
function writeLeadUpdate(writer, ctx, lead, changes, origin) {
    if (changes.status)
        changes = { ...changes, isOpen: (0, lead_types_1.isOpenStage)(changes.status) };
    const merged = { ...lead, ...changes };
    const scored = scoreChanges(lead.score, merged, ctx.settings);
    const update = { ...changes, ...scored.changes, revision: lead.revision + 1, updatedAt: (0, serialize_1.ts)(ctx.now) };
    writer.update(ctx.store.doc(lead.workspaceId, 'leads', lead.id), update);
    if (scored.crossed && !merged.archived && (0, lead_types_1.isOpenStage)(merged.status)) {
        (0, enqueue_1.emitEvent)(writer, ctx.store, lead.workspaceId, {
            type: 'lead.score_threshold_crossed', leadId: lead.id, origin,
            before: { score: lead.score }, after: { score: scored.changes.score },
        }, ctx.now);
    }
    return { ...merged, ...update };
}
/**
 * Moves ownership. Open work owned by the previous owner (or nobody) follows the
 * lead. All reads (pending follow-ups) must already have happened.
 */
function writeAssignment(writer, ctx, lead, ownerId, pending, actor, origin, options = {}) {
    const moved = pending.filter((f) => f.ownerId === lead.assignedTo || f.ownerId === null);
    for (const f of moved) {
        ;
        writer.update(ctx.store.doc(lead.workspaceId, 'leadFollowUps', f.id), { ownerId, updatedAt: (0, serialize_1.ts)(ctx.now) });
    }
    writeActivity(writer, ctx, lead.workspaceId, lead.id, actor, options.type ?? 'assigned', ownerId ? (options.type === 'claimed' ? 'Claimed from the unassigned queue' : 'Owner assigned') : 'Returned to the unassigned queue', { from: lead.assignedTo, to: ownerId, reason: options.reason ?? null });
    if (ownerId) {
        (0, enqueue_1.emitEvent)(writer, ctx.store, lead.workspaceId, {
            type: 'lead.assigned', leadId: lead.id, origin,
            before: { assignedTo: lead.assignedTo }, after: { assignedTo: ownerId },
        }, ctx.now);
    }
    return writeLeadUpdate(writer, ctx, lead, { ...options.extra, assignedTo: ownerId }, origin);
}
async function readPendingFollowUps(tx, store, workspaceId, leadId) {
    const snap = await tx.get(store.col(workspaceId, 'leadFollowUps').where('leadId', '==', leadId).where('status', '==', 'pending'));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
/** nextFollowUpAt is always the earliest pending item. */
function nextFollowUp(pending) {
    const first = [...pending].sort((a, b) => a.dueAt.toMillis() - b.dueAt.toMillis() || a.id.localeCompare(b.id))[0];
    return { nextFollowUpAt: first?.dueAt ?? null, primaryFollowUpId: first?.id ?? null };
}
function scheduleFollowUpJobs(writer, ctx, workspaceId, followUp) {
    const payload = { followUpId: followUp.id, leadId: followUp.leadId, scheduleVersion: followUp.scheduleVersion };
    const due = followUp.dueAt.toDate();
    (0, enqueue_1.enqueueJob)(writer, ctx.store, workspaceId, 'follow_up_due', payload, { now: ctx.now, dueAt: due, id: `fu-due-${followUp.id}-${followUp.scheduleVersion}` });
    (0, enqueue_1.enqueueJob)(writer, ctx.store, workspaceId, 'follow_up_overdue', payload, {
        now: ctx.now,
        dueAt: new Date(due.getTime() + ctx.settings.sla.overdueGraceMinutes * 60_000),
        id: `fu-overdue-${followUp.id}-${followUp.scheduleVersion}`,
    });
}
function createFollowUp(writer, ctx, workspaceId, leadId, input, actor, origin) {
    const ref = input.id
        ? ctx.store.doc(workspaceId, 'leadFollowUps', input.id)
        : ctx.store.col(workspaceId, 'leadFollowUps').doc();
    const followUp = {
        workspaceId, leadId,
        ownerId: input.ownerId,
        type: input.type,
        title: input.title.slice(0, 200),
        notes: input.notes ?? null,
        dueAt: (0, serialize_1.ts)(input.dueAt),
        status: 'pending',
        outcome: null,
        completedAt: null,
        completedBy: null,
        scheduleVersion: 1,
        origin,
        createdBy: actor.id ?? actor.type,
        createdAt: (0, serialize_1.ts)(ctx.now),
        updatedAt: (0, serialize_1.ts)(ctx.now),
    };
    writer.set(ref, followUp);
    const record = { id: ref.id, ...followUp };
    scheduleFollowUpJobs(writer, ctx, workspaceId, record);
    writeActivity(writer, ctx, workspaceId, leadId, actor, 'follow_up_created', `Follow-up scheduled: ${followUp.title}`, { followUpId: ref.id, dueAt: input.dueAt.toISOString(), type: input.type });
    return record;
}
function cancelFollowUps(writer, ctx, followUps, reason, actor) {
    for (const f of followUps) {
        ;
        writer.update(ctx.store.doc(f.workspaceId, 'leadFollowUps', f.id), {
            status: 'cancelled', outcome: reason, updatedAt: (0, serialize_1.ts)(ctx.now),
        });
        writeActivity(writer, ctx, f.workspaceId, f.leadId, actor, 'follow_up_cancelled', `Follow-up cancelled: ${f.title}`, { followUpId: f.id, reason });
    }
}
/** One schedule per lead; newer human activity replaces it. */
function scheduleInactivity(writer, ctx, workspaceId, leadId, basis) {
    (0, enqueue_1.enqueueJob)(writer, ctx.store, workspaceId, 'inactivity_check', { leadId, basisAt: basis.toISOString() }, {
        now: ctx.now,
        dueAt: new Date(basis.getTime() + ctx.settings.sla.staleAfterDays * exports.DAY_MS),
        id: `inactive-${leadId}`,
    });
}
function firstResponseDue(createdAt, settings) {
    return (0, calendar_1.addBusinessMinutes)(createdAt, settings.sla.firstResponseBusinessMinutes, settings.calendar);
}
const later = (current, at) => (!current || ((0, serialize_1.toDate)(current)?.getTime() ?? 0) < at.getTime() ? (0, serialize_1.ts)(at) : current);
/**
 * An outgoing attempt is the first sales response. Answered calls and customer
 * replies are also tracked separately. Notes never count as contact.
 */
function contactEffects(lead, input, at) {
    if (input.type === 'note')
        return {};
    const inbound = input.type === 'reply' || input.direction === 'inbound';
    const answered = input.type === 'call' && input.outcome === 'answered';
    const attempt = !inbound;
    const engagement = { ...lead.engagement };
    const changes = {};
    if (attempt) {
        if (!lead.firstResponseAt || at < lead.firstResponseAt.toDate())
            changes.firstResponseAt = (0, serialize_1.ts)(at);
    }
    if (attempt || answered || input.type === 'meeting' || input.type === 'reply') {
        changes.lastContactedAt = later(lead.lastContactedAt, at);
    }
    if (answered)
        changes.lastAnsweredCallAt = later(lead.lastAnsweredCallAt, at);
    if (input.type === 'reply' || (input.type === 'email' && inbound) || (input.type === 'whatsapp' && inbound)) {
        engagement.replies++;
        changes.lastCustomerReplyAt = later(lead.lastCustomerReplyAt, at);
    }
    if (input.type === 'meeting')
        engagement.meetings++;
    if (answered || input.type === 'meeting' || inbound)
        engagement.interactions++;
    changes.engagement = engagement;
    return changes;
}
const isContactAttempt = (input) => input.type !== 'note' && input.type !== 'reply' && input.direction !== 'inbound';
exports.isContactAttempt = isContactAttempt;
//# sourceMappingURL=lead-domain.js.map