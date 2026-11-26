"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Store = exports.GLOBAL_COLLECTIONS = exports.COLLECTIONS = void 0;
exports.safeId = safeId;
/** Every API-owned collection lives below its workspace, so a path can never cross tenants. */
exports.COLLECTIONS = [
    'leads', 'leadActivities', 'leadFollowUps', 'leadAutomationRules', 'leadAutomationRuns', 'leadSources',
    'leadResearch', 'leadSuppression',
    // supporting records
    'leadSettings', 'leadJobs', 'leadAutomationEffects', 'leadDuplicates', 'leadMatchKeys', 'leadMerges',
    'leadImports', 'leadDrafts', 'leadDeliveries', 'leadAudit', 'leadTouches', 'leadSavedViews',
    'leadNotifications', 'leadUserPrefs', 'leadIdempotency', 'leadCounters', 'leadCallbackEvents',
    'leadBulkJobs', 'leadSequences', 'leadEnrollments', 'leadResearchSchedules', 'leadCalibrations',
    'leadPipelines', 'leadLandingPages', 'leadAttributionModels',
];
/** Top-level API-owned lookups that resolve an unauthenticated identifier to a workspace. */
exports.GLOBAL_COLLECTIONS = ['leadIntakeForms', 'leadIntegrations', 'leadPublicPages'];
class Store {
    db;
    constructor(db) {
        this.db = db;
    }
    col(workspaceId, name) {
        if (!workspaceId || workspaceId.includes('/'))
            throw new Error('A workspace is required for data access');
        return this.db.collection(`workspaces/${workspaceId}/${name}`);
    }
    doc(workspaceId, name, id) {
        return this.col(workspaceId, name).doc(safeId(id));
    }
    global(name) {
        return this.db.collection(name);
    }
    workspace(workspaceId) {
        return this.db.collection('workspaces').doc(safeId(workspaceId));
    }
    member(workspaceId, uid) {
        return this.workspace(workspaceId).collection('members').doc(safeId(uid));
    }
    user(uid) {
        return this.db.collection('users').doc(safeId(uid));
    }
    /** The legacy top-level collection read by the existing Clients pages. */
    clients() {
        return this.db.collection('clients');
    }
}
exports.Store = Store;
/** A path segment supplied by a caller must never be able to address another collection. */
function safeId(id) {
    if (typeof id !== 'string' || !id || id.length > 200 || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) {
        // An impossible ID resolves to a missing document, which callers report as NOT_FOUND.
        return 'invalid-id';
    }
    return id;
}
//# sourceMappingURL=store.js.map