import { App, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth, Auth } from 'firebase-admin/auth'
import { Firestore, getFirestore } from 'firebase-admin/firestore'
import type { AppConfig } from '../config/config'

export const FIRESTORE = Symbol('FIRESTORE')
export const FIREBASE_AUTH = Symbol('FIREBASE_AUTH')

const configured = new WeakSet<Firestore>()

/**
 * Credentials come from Application Default Credentials
 * (GOOGLE_APPLICATION_CREDENTIALS or the host's service account). Key material is
 * never read from the repository.
 */
export function initFirebase(config: AppConfig): { app: App; db: Firestore; auth: Auth } {
  const app = getApps()[0] ?? initializeApp({ projectId: config.projectId })
  const db = getFirestore(app)
  if (!configured.has(db)) {
    db.settings({ ignoreUndefinedProperties: true })
    configured.add(db)
  }
  return { app, db, auth: getAuth(app) }
}
