"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FIREBASE_AUTH = exports.FIRESTORE = void 0;
exports.initFirebase = initFirebase;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
exports.FIRESTORE = Symbol('FIRESTORE');
exports.FIREBASE_AUTH = Symbol('FIREBASE_AUTH');
const configured = new WeakSet();
/**
 * Credentials come from Application Default Credentials
 * (GOOGLE_APPLICATION_CREDENTIALS or the host's service account). Key material is
 * never read from the repository.
 */
function initFirebase(config) {
    const app = (0, app_1.getApps)()[0] ?? (0, app_1.initializeApp)({ projectId: config.projectId });
    const db = (0, firestore_1.getFirestore)(app);
    if (!configured.has(db)) {
        db.settings({ ignoreUndefinedProperties: true });
        configured.add(db);
    }
    return { app, db, auth: (0, auth_1.getAuth)(app) };
}
//# sourceMappingURL=firebase.js.map