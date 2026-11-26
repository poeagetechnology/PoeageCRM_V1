"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.leadInput = exports.inHours = exports.TestClock = void 0;
exports.startHarness = startHarness;
// Runs the real API against the Firebase Auth and Firestore emulators.
const node_crypto_1 = require("node:crypto");
const firestore_1 = require("firebase-admin/firestore");
const bootstrap_1 = require("../../src/bootstrap");
const clock_1 = require("../../src/common/clock");
const config_1 = require("../../src/config/config");
const store_1 = require("../../src/data/store");
const firebase_1 = require("../../src/firebase/firebase");
process.env.LOG_LEVEL ||= 'silent';
class TestClock extends clock_1.Clock {
    offset = 0;
    now() {
        return new Date(Date.now() + this.offset);
    }
    advance(ms) {
        this.offset += ms;
    }
    setTo(date) {
        this.offset = date.getTime() - Date.now();
    }
    reset() {
        this.offset = 0;
    }
}
exports.TestClock = TestClock;
const PASSWORD = 'emulator-only-password';
async function startHarness(env = {}) {
    if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
        throw new Error('Integration tests must run inside the Firebase emulators (npm run test:emulator).');
    }
    const config = (0, config_1.loadConfig)({
        ...process.env,
        NODE_ENV: 'test',
        FIREBASE_PROJECT_ID: 'demo-poeagecrm',
        RATE_LIMIT_DEFAULT: '100000',
        RATE_LIMIT_INTAKE: '100000',
        RATE_LIMIT_AI: '100000',
        RATE_LIMIT_IMPORT: '100000',
        RATE_LIMIT_CALLBACK: '100000',
        ...env,
    });
    const clock = new TestClock();
    const app = await (0, bootstrap_1.createApp)(config, clock);
    await app.listen(0, '127.0.0.1');
    const url = `http://127.0.0.1:${app.getHttpServer().address().port}/api/v1`;
    const store = app.get(store_1.Store);
    const auth = app.get(firebase_1.FIREBASE_AUTH);
    async function signIn(email) {
        const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }) });
        const body = await response.json();
        if (!body.idToken)
            throw new Error(`Sign-in failed for ${email}`);
        return body.idToken;
    }
    async function createUser(role, workspaceId, name = role) {
        const email = `${name}-${(0, node_crypto_1.randomUUID)().slice(0, 8)}@example.test`.toLowerCase();
        const record = await auth.createUser({ email, password: PASSWORD, displayName: name, emailVerified: true });
        await store.member(workspaceId, record.uid).set({ userId: record.uid, role, joinedAt: firestore_1.Timestamp.now() });
        await store.user(record.uid).set({ uid: record.uid, email, displayName: name, workspaceId, role, createdAt: firestore_1.Timestamp.now() });
        return { uid: record.uid, email, role, name, token: await signIn(email) };
    }
    return {
        app, config, clock, store, auth, url, signIn, createUser,
        async createWorkspace(label) {
            const id = `ws-${label}-${(0, node_crypto_1.randomUUID)().slice(0, 8)}`;
            await store.workspace(id).set({ name: label, ownerId: id, planId: 'starter', subscriptionStatus: 'active', createdAt: firestore_1.Timestamp.now() });
            return { id, admin: await createUser('admin', id, `admin-${label}`) };
        },
        async api(user, method, path, body, headers = {}) {
            const response = await fetch(`${url}${path}`, {
                method,
                headers: {
                    ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
                    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                    ...headers,
                },
                body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
            });
            const text = await response.text();
            let parsed = text;
            try {
                parsed = text ? JSON.parse(text) : null;
            }
            catch { /* non-JSON response */ }
            return { status: response.status, body: parsed, headers: response.headers, text };
        },
        close: () => app.close(),
    };
}
const inHours = (clock, hours) => new Date(clock.now().getTime() + hours * 3_600_000).toISOString();
exports.inHours = inHours;
const leadInput = (overrides = {}) => {
    const suffix = (0, node_crypto_1.randomUUID)().slice(0, 8);
    return {
        name: `Contact ${suffix}`,
        company: `Company ${suffix}`,
        email: `contact-${suffix}@example.test`,
        phone: `+9198${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        industry: 'Manufacturing',
        ...overrides,
    };
};
exports.leadInput = leadInput;
//# sourceMappingURL=harness.js.map