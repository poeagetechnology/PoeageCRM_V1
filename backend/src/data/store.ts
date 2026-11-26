import { CollectionReference, DocumentData, Firestore } from 'firebase-admin/firestore'

/** Every API-owned collection lives below its workspace, so a path can never cross tenants. */
export const COLLECTIONS = [
  'leads', 'leadActivities', 'leadFollowUps', 'leadAutomationRules', 'leadAutomationRuns', 'leadSources',
  'leadResearch', 'leadSuppression',
  // supporting records
  'leadSettings', 'leadJobs', 'leadAutomationEffects', 'leadDuplicates', 'leadMatchKeys', 'leadMerges',
  'leadImports', 'leadDrafts', 'leadDeliveries', 'leadAudit', 'leadTouches', 'leadSavedViews',
  'leadNotifications', 'leadUserPrefs', 'leadIdempotency', 'leadCounters', 'leadCallbackEvents',
  'leadBulkJobs', 'leadSequences', 'leadEnrollments', 'leadResearchSchedules', 'leadCalibrations',
  'leadPipelines', 'leadLandingPages', 'leadAttributionModels',
] as const
export type CollectionName = (typeof COLLECTIONS)[number]

/** Top-level API-owned lookups that resolve an unauthenticated identifier to a workspace. */
export const GLOBAL_COLLECTIONS = ['leadIntakeForms', 'leadIntegrations', 'leadPublicPages'] as const

export class Store {
  constructor(readonly db: Firestore) {}

  col<T = DocumentData>(workspaceId: string, name: CollectionName) {
    if (!workspaceId || workspaceId.includes('/')) throw new Error('A workspace is required for data access')
    return this.db.collection(`workspaces/${workspaceId}/${name}`) as CollectionReference<T>
  }

  doc<T = DocumentData>(workspaceId: string, name: CollectionName, id: string) {
    return this.col<T>(workspaceId, name).doc(safeId(id))
  }

  global(name: (typeof GLOBAL_COLLECTIONS)[number]) {
    return this.db.collection(name)
  }

  workspace(workspaceId: string) {
    return this.db.collection('workspaces').doc(safeId(workspaceId))
  }

  member(workspaceId: string, uid: string) {
    return this.workspace(workspaceId).collection('members').doc(safeId(uid))
  }

  user(uid: string) {
    return this.db.collection('users').doc(safeId(uid))
  }

  /** The legacy top-level collection read by the existing Clients pages. */
  clients() {
    return this.db.collection('clients')
  }
}

/** A path segment supplied by a caller must never be able to address another collection. */
export function safeId(id: string): string {
  if (typeof id !== 'string' || !id || id.length > 200 || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) {
    // An impossible ID resolves to a missing document, which callers report as NOT_FOUND.
    return 'invalid-id'
  }
  return id
}
