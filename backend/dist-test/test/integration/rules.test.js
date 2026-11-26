"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Slice 1 gate: direct browser access to Firestore cannot reach another
// workspace's records or any API-owned collection.
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_test_1 = require("node:test");
const rules_unit_testing_1 = require("@firebase/rules-unit-testing");
const firestore_1 = require("firebase/firestore");
const store_1 = require("../../src/data/store");
const A = 'rules-ws-a';
const B = 'rules-ws-b';
(0, node_test_1.describe)('Firestore security rules', () => {
    let env;
    (0, node_test_1.before)(async () => {
        const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
        env = await (0, rules_unit_testing_1.initializeTestEnvironment)({
            // The emulator runs in single-project mode. Suites run one at a time, so
            // clearing between rules tests cannot disturb another suite.
            projectId: 'demo-poeagecrm',
            firestore: { host, port: Number(port), rules: (0, node_fs_1.readFileSync)((0, node_path_1.resolve)(process.cwd(), '../firestore.rules'), 'utf8') },
        });
    });
    (0, node_test_1.after)(() => env.cleanup());
    (0, node_test_1.beforeEach)(async () => {
        await env.clearFirestore();
        await env.withSecurityRulesDisabled(async (context) => {
            const db = context.firestore();
            for (const [ws, members] of [
                [A, { adminA: 'admin', salesA: 'sales_user', devA: 'developer', gone: 'sales_user' }],
                [B, { adminB: 'admin' }],
            ]) {
                await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', ws), { name: ws, ownerId: ws === A ? 'adminA' : 'adminB' });
                for (const [uid, role] of Object.entries(members)) {
                    await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', ws, 'members', uid), { userId: uid, role, ...(uid === 'gone' ? { disabled: true } : {}) });
                }
                for (const name of store_1.COLLECTIONS) {
                    await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', ws, name, 'record'), { workspaceId: ws, leadId: 'record', userId: 'salesA' });
                }
                await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'clients', `client-${ws}`), { workspaceId: ws, name: 'x' });
                await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'invoices', `invoice-${ws}`), { workspaceId: ws });
            }
            for (const name of store_1.GLOBAL_COLLECTIONS)
                await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, name, 'record'), { workspaceId: A, secret: 's' });
        });
    });
    const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).firestore();
    (0, node_test_1.it)('denies every browser read and write of API-owned collections, even to the workspace admin', async () => {
        const db = as('adminA');
        for (const name of store_1.COLLECTIONS) {
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'workspaces', A, name, 'record')));
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDocs)((0, firestore_1.collection)(db, 'workspaces', A, name)));
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', A, name, 'new'), { workspaceId: A }));
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.updateDoc)((0, firestore_1.doc)(db, 'workspaces', A, name, 'record'), { workspaceId: A, tampered: true }));
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.deleteDoc)((0, firestore_1.doc)(db, 'workspaces', A, name, 'record')));
        }
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDocs)((0, firestore_1.query)((0, firestore_1.collectionGroup)(db, 'leads'), (0, firestore_1.where)('workspaceId', '==', A))));
        for (const name of store_1.GLOBAL_COLLECTIONS) {
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, name, 'record')));
            await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, name, 'mine'), { workspaceId: A }));
        }
    });
    (0, node_test_1.it)('keeps legacy records inside their workspace', async () => {
        const db = as('adminA');
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'clients', `client-${A}`)));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'clients', `client-${B}`)));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDocs)((0, firestore_1.query)((0, firestore_1.collection)(db, 'clients'), (0, firestore_1.where)('workspaceId', '==', B))));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.updateDoc)((0, firestore_1.doc)(db, 'clients', `client-${B}`), { name: 'stolen' }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.updateDoc)((0, firestore_1.doc)(db, 'clients', `client-${A}`), { workspaceId: B }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'clients', 'planted'), { workspaceId: B }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'workspaces', B, 'members', 'adminB')));
    });
    (0, node_test_1.it)('gives sales users read access to Clients without write access to the legacy CRM', async () => {
        const db = as('salesA');
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'clients', `client-${A}`)));
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.getDocs)((0, firestore_1.query)((0, firestore_1.collection)(db, 'clients'), (0, firestore_1.where)('workspaceId', '==', A))));
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'attendance', 'punch'), { workspaceId: A, userId: 'salesA' }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(db, 'invoices', `invoice-${A}`)));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.updateDoc)((0, firestore_1.doc)(db, 'clients', `client-${A}`), { name: 'changed' }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'clients', 'new-by-sales'), { workspaceId: A }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.deleteDoc)((0, firestore_1.doc)(db, 'clients', `client-${A}`)));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDocs)((0, firestore_1.query)((0, firestore_1.collection)(db, 'employees'), (0, firestore_1.where)('workspaceId', '==', A))));
    });
    (0, node_test_1.it)('leaves existing roles unchanged and locks out disabled members', async () => {
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.setDoc)((0, firestore_1.doc)(as('devA'), 'clients', 'by-developer'), { workspaceId: A }));
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.getDoc)((0, firestore_1.doc)(as('devA'), 'invoices', `invoice-${A}`)));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.getDoc)((0, firestore_1.doc)(as('gone'), 'clients', `client-${A}`)));
    });
    (0, node_test_1.it)('lets an admin invite a sales user but not escalate to admin', async () => {
        const db = as('adminA');
        const invite = (role) => ({
            email: 'new@example.test', role, status: 'pending', createdBy: 'adminA',
            expiresAt: firestore_1.Timestamp.fromMillis(Date.now() + 86_400_000),
        });
        await (0, rules_unit_testing_1.assertSucceeds)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', A, 'invites', 'sales'), invite('sales_user')));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', A, 'invites', 'admin'), invite('admin')));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.setDoc)((0, firestore_1.doc)(as('salesA'), 'workspaces', A, 'invites', 'self'), { ...invite('sales_user'), createdBy: 'salesA' }));
        await (0, rules_unit_testing_1.assertFails)((0, firestore_1.updateDoc)((0, firestore_1.doc)(as('salesA'), 'workspaces', A, 'members', 'salesA'), { role: 'admin' }));
    });
    // Regression: the permissions the six original roles had must not change.
    (0, node_test_1.it)('keeps the original permission matrix for every existing role and legacy collection', async () => {
        const roles = ['admin', 'project_manager', 'team_lead', 'developer', 'hr', 'finance'];
        const collections = ['clients', 'contacts', 'projects', 'tasks', 'employees', 'payroll', 'attendance', 'invoices', 'clientSubscriptions'];
        const canRead = (role, name) => name !== 'payroll' || ['admin', 'finance', 'hr'].includes(role);
        const canWrite = (role, name) => name === 'payroll' ? ['admin', 'finance'].includes(role)
            : name === 'employees' ? ['admin', 'hr'].includes(role)
                : true;
        await env.withSecurityRulesDisabled(async (context) => {
            const db = context.firestore();
            for (const role of roles) {
                await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, 'workspaces', A, 'members', `matrix-${role}`), { userId: `matrix-${role}`, role });
                for (const name of collections) {
                    await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, name, `m-${role}`), { workspaceId: A });
                    await (0, firestore_1.setDoc)((0, firestore_1.doc)(db, name, `d-${role}`), { workspaceId: A });
                }
            }
        });
        const expect = (allowed, operation) => (allowed ? (0, rules_unit_testing_1.assertSucceeds)(operation) : (0, rules_unit_testing_1.assertFails)(operation));
        for (const role of roles) {
            const db = as(`matrix-${role}`);
            for (const name of collections) {
                await expect(canRead(role, name), (0, firestore_1.getDoc)((0, firestore_1.doc)(db, name, `m-${role}`)));
                await expect(canRead(role, name), (0, firestore_1.getDocs)((0, firestore_1.query)((0, firestore_1.collection)(db, name), (0, firestore_1.where)('workspaceId', '==', A))));
                await expect(canWrite(role, name), (0, firestore_1.setDoc)((0, firestore_1.doc)(db, name, `new-${role}`), { workspaceId: A }));
                await expect(canWrite(role, name), (0, firestore_1.updateDoc)((0, firestore_1.doc)(db, name, `m-${role}`), { note: 'changed' }));
                await expect(canWrite(role, name), (0, firestore_1.deleteDoc)((0, firestore_1.doc)(db, name, `d-${role}`)));
            }
        }
    });
});
//# sourceMappingURL=rules.test.js.map