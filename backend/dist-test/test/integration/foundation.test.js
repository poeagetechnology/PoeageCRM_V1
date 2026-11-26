"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Slice 1 gate: two workspaces stay isolated through the API.
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const harness_1 = require("./harness");
(0, node_test_1.describe)('foundation: authentication, tenant isolation and roles', () => {
    let h;
    let a;
    let b;
    let leadB;
    let followUpB;
    (0, node_test_1.before)(async () => {
        h = await (0, harness_1.startHarness)();
        a = await h.createWorkspace('alpha');
        b = await h.createWorkspace('bravo');
        const created = await h.api(b.admin, 'POST', '/leads', (0, harness_1.leadInput)());
        strict_1.default.equal(created.status, 201, created.text);
        leadB = created.body.lead;
        const followUp = await h.api(b.admin, 'POST', `/leads/${leadB.id}/follow-ups`, { type: 'call', title: 'Call back', dueAt: new Date(Date.now() + 86_400_000).toISOString() });
        strict_1.default.equal(followUp.status, 201, followUp.text);
        followUpB = followUp.body.id;
    });
    (0, node_test_1.after)(() => h.close());
    (0, node_test_1.it)('serves health without sign-in and OpenAPI beneath /api/v1', async () => {
        strict_1.default.equal((await h.api(null, 'GET', '/health')).status, 200);
        strict_1.default.equal((await h.api(null, 'GET', '/health/ready')).status, 200);
        const openapi = await h.api(null, 'GET', '/openapi.json');
        strict_1.default.equal(openapi.status, 200);
        const paths = Object.keys(openapi.body.paths);
        for (const required of ['/api/v1/auth/me', '/api/v1/leads', '/api/v1/leads/{id}', '/api/v1/leads/{id}/convert']) {
            strict_1.default.ok(paths.includes(required), `missing ${required}`);
        }
        // DTO schemas come from the compiler plugin.
        strict_1.default.ok(openapi.body.components.schemas.CreateLeadDto.properties.company);
    });
    (0, node_test_1.it)('rejects missing, malformed, forged and expired tokens', async () => {
        const missing = await h.api(null, 'GET', '/leads');
        strict_1.default.equal(missing.status, 401);
        strict_1.default.equal(missing.body.error.code, 'UNAUTHENTICATED');
        strict_1.default.ok(missing.body.error.requestId);
        const invalid = await h.api({ ...a.admin, token: 'not-a-token' }, 'GET', '/leads');
        strict_1.default.equal(invalid.status, 401);
        const now = Math.floor(Date.now() / 1000);
        const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
        const expired = `${part({ alg: 'none', typ: 'JWT' })}.${part({
            iss: 'https://securetoken.google.com/demo-poeagecrm', aud: 'demo-poeagecrm', sub: a.admin.uid, user_id: a.admin.uid,
            iat: now - 7200, auth_time: now - 7200, exp: now - 3600,
        })}.`;
        const expiredResponse = await h.api({ ...a.admin, token: expired }, 'GET', '/leads');
        strict_1.default.equal(expiredResponse.status, 401);
    });
    (0, node_test_1.it)('rejects revoked sessions and removed members', async () => {
        const member = await h.createUser('sales_user', a.id, 'leaver');
        strict_1.default.equal((await h.api(member, 'GET', '/auth/me')).status, 200);
        await h.store.member(a.id, member.uid).delete();
        const removed = await h.api(member, 'GET', '/leads');
        strict_1.default.equal(removed.status, 403);
        strict_1.default.equal(removed.body.error.code, 'FORBIDDEN');
        const revoked = await h.createUser('sales_user', a.id, 'revoked');
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await h.auth.revokeRefreshTokens(revoked.uid);
        strict_1.default.equal((await h.api(revoked, 'GET', '/leads')).status, 401);
    });
    (0, node_test_1.it)('treats a requested workspace as a selection that membership must grant', async () => {
        const switched = await h.api(a.admin, 'GET', '/leads', undefined, { 'X-Workspace-Id': b.id });
        strict_1.default.equal(switched.status, 403);
        const traversal = await h.api(a.admin, 'GET', '/leads', undefined, { 'X-Workspace-Id': `${a.id}/members` });
        strict_1.default.equal(traversal.status, 403);
        const own = await h.api(a.admin, 'GET', '/leads', undefined, { 'X-Workspace-Id': a.id });
        strict_1.default.equal(own.status, 200);
    });
    (0, node_test_1.it)('cannot read or change another workspace by reusing record IDs', async () => {
        const attempts = [
            ['GET', `/leads/${leadB.id}`],
            ['PATCH', `/leads/${leadB.id}`, { revision: leadB.revision, name: 'Hijack' }],
            ['POST', `/leads/${leadB.id}/assign`, { revision: leadB.revision, assigneeId: a.admin.uid }],
            ['POST', `/leads/${leadB.id}/status`, { revision: leadB.revision, status: 'lost', lossReason: 'budget' }],
            ['POST', `/leads/${leadB.id}/archive`, { revision: leadB.revision, reason: 'x' }],
            ['POST', `/leads/${leadB.id}/convert`, { markWon: true }],
            ['POST', `/leads/${leadB.id}/convert/request`, { markWon: true }],
            ['GET', `/leads/${leadB.id}/convert/candidates`],
            ['GET', `/leads/${leadB.id}/activities`],
            ['POST', `/leads/${leadB.id}/activities`, { type: 'note', summary: 'x' }],
            ['GET', `/leads/${leadB.id}/follow-ups`],
            ['GET', `/leads/${leadB.id}/touches`],
            ['GET', `/leads/${leadB.id}/duplicates`],
            ['PATCH', `/follow-ups/${followUpB}`, { action: 'cancel' }],
            ['POST', `/leads/${leadB.id}/consent`, { revision: leadB.revision, channel: 'email', status: 'opted_out', source: 'x' }],
        ];
        for (const [method, path, body] of attempts) {
            const response = await h.api(a.admin, method, path, body);
            strict_1.default.equal(response.status, 404, `${method} ${path} -> ${response.status} ${response.text}`);
        }
        const list = await h.api(a.admin, 'GET', '/leads');
        strict_1.default.equal(list.body.items.length, 0);
        const followUps = await h.api(a.admin, 'GET', '/follow-ups');
        strict_1.default.equal(followUps.body.items.length, 0);
        const untouched = await h.api(b.admin, 'GET', `/leads/${leadB.id}`);
        strict_1.default.equal(untouched.body.revision >= leadB.revision, true);
        strict_1.default.notEqual(untouched.body.name, 'Hijack');
    });
    (0, node_test_1.it)('rejects protected fields, bad values and unknown properties', async () => {
        for (const extra of [{ workspaceId: b.id }, { score: 100 }, { status: 'won' }, { convertedClientId: 'x' }, { createdBy: 'someone' }]) {
            const response = await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)(extra));
            strict_1.default.equal(response.status, 400, JSON.stringify(extra));
            strict_1.default.equal(response.body.error.code, 'VALIDATION_ERROR');
        }
        strict_1.default.equal((await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)({ email: 'nope' }))).status, 400);
        strict_1.default.equal((await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)({ source: 'unknown_source' }))).status, 400);
        strict_1.default.equal((await h.api(a.admin, 'GET', '/leads?status=sideways')).status, 400);
        strict_1.default.equal((await h.api(a.admin, 'GET', '/leads?cursor=bm90LWEtY3Vyc29y')).status, 400);
        const badJson = await h.api(a.admin, 'POST', '/leads', '{"name":');
        strict_1.default.equal(badJson.status, 400);
        const huge = await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)({ notes: 'x'.repeat(200_000) }));
        strict_1.default.equal(huge.status, 413);
    });
    (0, node_test_1.it)('accepts the specification example payload', async () => {
        const response = await h.api(a.admin, 'POST', '/leads', {
            name: 'Contact name', company: 'Example Manufacturing', email: 'contact@example.com', phone: '+919812345678',
            industry: 'Manufacturing', source: 'website', status: 'new', priority: 'medium', notes: 'Requested a CRM demo',
        });
        strict_1.default.equal(response.status, 201, response.text);
    });
    (0, node_test_1.it)('gives developer, HR, finance and unapproved platform support no lead access', async () => {
        for (const role of ['developer', 'hr', 'finance', 'super_admin']) {
            const user = await h.createUser(role, a.id);
            strict_1.default.equal((await h.api(user, 'GET', '/leads')).status, 403, role);
            strict_1.default.equal((await h.api(user, 'POST', '/leads', (0, harness_1.leadInput)())).status, 403, role);
            strict_1.default.equal((await h.api(user, 'GET', '/settings')).status, 403, role);
        }
    });
    (0, node_test_1.it)('allows only explicit grants and approved, time-limited support access', async () => {
        const finance = await h.createUser('finance', a.id, 'granted-finance');
        const support = await h.createUser('super_admin', a.id, 'support');
        const settings = (await h.api(a.admin, 'GET', '/settings')).body;
        const update = await h.api(a.admin, 'PATCH', '/settings', {
            revision: settings.revision,
            changes: {
                access: {
                    grants: { [finance.uid]: [{ permission: 'lead.read', scope: 'workspace' }] },
                    supportPolicy: { approved: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
                },
            },
        });
        strict_1.default.equal(update.status, 200, update.text);
        strict_1.default.equal((await h.api(finance, 'GET', '/leads')).status, 200);
        strict_1.default.equal((await h.api(finance, 'POST', '/leads', (0, harness_1.leadInput)())).status, 403);
        strict_1.default.equal((await h.api(support, 'GET', '/leads')).status, 200);
        strict_1.default.equal((await h.api(support, 'POST', '/leads', (0, harness_1.leadInput)())).status, 403);
        h.clock.advance(2 * 3_600_000);
        strict_1.default.equal((await h.api(support, 'GET', '/leads')).status, 403);
        h.clock.reset();
    });
    (0, node_test_1.it)('limits sales users to their own leads and the queue to authorized claimers', async () => {
        const salesOne = await h.createUser('sales_user', a.id, 'sales-one');
        const salesTwo = await h.createUser('sales_user', a.id, 'sales-two');
        const mine = (await h.api(salesOne, 'POST', '/leads', (0, harness_1.leadInput)())).body.lead;
        strict_1.default.equal(mine.assignedTo, salesOne.uid);
        strict_1.default.equal((await h.api(salesTwo, 'GET', `/leads/${mine.id}`)).status, 404);
        const otherList = await h.api(salesTwo, 'GET', '/leads?owner=' + salesOne.uid);
        strict_1.default.equal(otherList.body.items.length, 0);
        const steal = await h.api(salesOne, 'POST', '/leads', (0, harness_1.leadInput)({ assignedTo: salesTwo.uid }));
        strict_1.default.equal(steal.status, 403);
        const reassign = await h.api(salesOne, 'POST', `/leads/${mine.id}/assign`, { revision: mine.revision, assigneeId: salesTwo.uid });
        strict_1.default.equal(reassign.status, 403);
        const queued = (await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)())).body.lead;
        strict_1.default.equal(queued.assignedTo, null);
        strict_1.default.equal((await h.api(salesOne, 'GET', `/leads/${queued.id}`)).status, 200);
        const editQueued = await h.api(salesOne, 'PATCH', `/leads/${queued.id}`, { revision: queued.revision, priority: 'high' });
        strict_1.default.equal(editQueued.status, 403);
        // Two claimers race: exactly one wins.
        const results = await Promise.all([
            h.api(salesOne, 'POST', `/leads/${queued.id}/claim`),
            h.api(salesTwo, 'POST', `/leads/${queued.id}/claim`),
        ]);
        strict_1.default.deepEqual(results.map((r) => r.status).sort(), [200, 409], results.map((r) => r.text).join('\n'));
        const settings = (await h.api(a.admin, 'GET', '/settings')).body;
        await h.api(a.admin, 'PATCH', '/settings', { revision: settings.revision, changes: { access: { claimerRoles: ['admin'] } } });
        const hidden = (await h.api(a.admin, 'POST', '/leads', (0, harness_1.leadInput)())).body.lead;
        strict_1.default.equal((await h.api(salesOne, 'GET', `/leads/${hidden.id}`)).status, 404);
        strict_1.default.equal((await h.api(salesOne, 'POST', `/leads/${hidden.id}/claim`)).status, 403);
        const unassigned = await h.api(salesOne, 'GET', '/leads?owner=unassigned');
        strict_1.default.equal(unassigned.body.items.length, 0);
    });
    (0, node_test_1.it)('gives team leads their team only, and assignment within it', async () => {
        const lead = await h.createUser('team_lead', b.id, 'lead');
        const member = await h.createUser('sales_user', b.id, 'member');
        const outsider = await h.createUser('sales_user', b.id, 'outsider');
        const settings = (await h.api(b.admin, 'GET', '/settings')).body;
        await h.api(b.admin, 'PATCH', '/settings', {
            revision: settings.revision,
            changes: { access: { teams: [{ id: 't1', name: 'North', leadIds: [lead.uid], memberIds: [member.uid] }] } },
        });
        const inTeam = (await h.api(b.admin, 'POST', '/leads', (0, harness_1.leadInput)({ assignedTo: member.uid }))).body.lead;
        const outTeam = (await h.api(b.admin, 'POST', '/leads', (0, harness_1.leadInput)({ assignedTo: outsider.uid }))).body.lead;
        const list = await h.api(lead, 'GET', '/leads?pageSize=100');
        const ids = list.body.items.map((l) => l.id);
        strict_1.default.ok(ids.includes(inTeam.id));
        strict_1.default.ok(!ids.includes(outTeam.id));
        strict_1.default.equal((await h.api(lead, 'GET', `/leads/${outTeam.id}`)).status, 404);
        const toOutsider = await h.api(lead, 'POST', `/leads/${inTeam.id}/assign`, { revision: inTeam.revision, assigneeId: outsider.uid });
        strict_1.default.equal(toOutsider.status, 403);
        const toSelf = await h.api(lead, 'POST', `/leads/${inTeam.id}/assign`, { revision: inTeam.revision, assigneeId: lead.uid });
        strict_1.default.equal(toSelf.status, 200, toSelf.text);
    });
    (0, node_test_1.it)('allows only listed origins to call the API from a browser', async () => {
        const allowed = await fetch(`${h.url}/health`, { headers: { Origin: 'http://localhost:5173' } });
        strict_1.default.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        const denied = await fetch(`${h.url}/health`, { headers: { Origin: 'https://attacker.example' } });
        strict_1.default.equal(denied.headers.get('access-control-allow-origin'), null);
        strict_1.default.equal(allowed.headers.get('x-powered-by'), null);
        strict_1.default.equal(allowed.headers.get('x-content-type-options'), 'nosniff');
    });
});
//# sourceMappingURL=foundation.test.js.map