# Lead Automation: release handoff

Sources: the specification PDF (cited as p1–p19), the architecture plan (§1–§12) and the master prompt.

**Release status: not ready for production.** The code is written, type-checks, lints and builds. Sign-in, isolation, security rules and the intake-to-Client journey pass their tests. Automations, the worker, imports, reports, AI, outreach, the advanced features and every screen are still unexercised.

## 1. What has been verified

| Evidence | Result | Caveat |
|---|---|---|
| `npm run lint` (root, includes backend) | 0 errors, 0 warnings | Baseline failed with 2 errors and 39 warnings |
| `npm run build` (root) | Passes | Baseline chunk-size warning remains |
| `backend`: `npm run typecheck`, `npm run build` | Pass | |
| Start-up check | API boots (101 paths, 120 operations, every p12 route present); worker completes one pass on an empty emulator | Start-up only |
| `foundation.test.ts` on Auth + Firestore emulators | 12/12 on the current build | |
| `rules.test.ts` on the Firestore emulator | 6/6, including a 270-operation matrix for the six original roles | |
| `journey.test.ts` (intake to Client, concurrent conversion) | 12/12 on the current build; last five full runs were 30/30 | Does not run the worker, so a manual-versus-automation conversion race is still untested |
| Forced database-contention errors during conversion | Retries succeed with one Client; exhausted retries give a retryable 409; unrelated errors are not retried | Throwaway check, not part of the suites. See the note below |
| Worker jobs, automations, imports, reports, AI, outreach, advanced features | **No tests** | |
| React screens | **Never opened in a browser** | Type-check and build only. Keyboard, mobile and offline behaviour unverified |
| Anthropic provider | **Never called** | No key was used |
| Email / WhatsApp | **No provider exists** | Adapters report "unconfigured" and refuse to send |
| Composite indexes | **Unverified** | The emulator does not enforce them |
| Deployment, backup/restore, rollback | **Not performed** | |

**Intermittent conversion failure.** Simultaneous conversions of one lead sometimes returned a server error. The captured cause was `3 INVALID_ARGUMENT: Transaction is invalid or closed`, which the Firebase library does not retry. Conversion and conversion requests now retry it (`common/contention.ts`), and any other route that hits it returns a retryable 409. The error did not recur in the five full runs after the fix, so it has been handled only when forced. Watch for `transaction_retry` and `transaction_contention` log lines on staging. Production wording for this error has not been observed. Duplicate Clients were never created in any run.

## 2. Changes to existing behaviour: review before deploying

1. **Firestore rules** (affects the live CRM when deployed):
   - The original rules' ternary expressions made the Firestore emulator fail on *every* legacy operation (`ternary operator predicate is always boolean`). They are rewritten with `&&` / `||`. The permission matrix test passes. How the production rules engine treated the originals was not checked.
   - `sales_user` added: reads clients, contacts, projects, tasks and attendance; writes attendance only.
   - A member document with `disabled: true` is locked out.
2. **AI assistant**: it now calls the API; the browser key field is gone and any stored `crm_ai_key` is deleted on load. **Rotate any Anthropic key that was ever entered there.** Replies are no longer rendered with `dangerouslySetInnerHTML` (an HTML injection risk). Without the API or a server key it shows clearly labelled sample replies.
3. **Sidebar**: new Sales group; the fixed "3" notification badge is now a real unread count.
4. **Calendar** shows pending lead follow-ups read-only. **`formatDate`** now accepts Firestore Timestamps.
5. **Lint clean-up**: 24 unused imports removed and 14 disable comments added in existing files; backend override in `.eslintrc.cjs`.
6. **`backend/dist-test/` (102 compiled files) is in commit `a64bef3`.** It is now ignored. To stop tracking it: `git rm -r --cached backend/dist-test`.

## 3. Decisions that need an owner

Each is a workspace setting shown as "proposed, not approved" until an admin signs it off (Lead settings → Policy sign-off).

| Decision | Proposed default |
|---|---|
| Conversion authority | Admins convert. Project managers only by explicit grant. Sales users and team leads request |
| New Client defaults | `active` / `onboarded`; no total value unless the converter confirms one; onboarding task off |
| Team visibility and queue | Team = people sharing a configured team. Claimers: admin, team lead, sales user |
| Drafts | A person with `draft.approve` on the lead (including its owner) may approve their own draft |
| SLA | Asia/Kolkata, Mon–Fri 09:30–18:30, no holidays, 120 business minutes; first outgoing attempt counts |
| Retention | Off. Deletes only when switched on **and** signed off |
| Platform support | None. If approved: read-only with expiry |
| Automations | All seven starters install disabled |
| Messaging vendor | Not chosen. Implement `ChannelAdapter` and register it in `core.module.ts` |
| AI | Off per workspace. Needs `ANTHROPIC_API_KEY`, approved domains and a data-handling review |
| Score targets | Industry, service and region lists are empty, so those fit signals score 0 until configured |
| Legal | Privacy, consent wording and messaging-policy review (p14) |

### Conflicts in the sources and how they were resolved

| Conflict or ambiguity | Resolution |
|---|---|
| p10 "dedicated leads collection" vs §5 "under workspaces/{id}" | Under the workspace; `workspaceId` is still stored |
| p18 `lead_follow_up_due` vs p7 `lead.follow_up_due` | p7 name |
| p11 module names vs §3 | §3 |
| p7 "Won: run conversion" vs §4 "separately authorized" | The Won rule acts only with the authority of the person who recorded Won; otherwise it raises a request |
| p12 payload includes `status` | Accepted only as `new` |
| p6 "should have a next action" | Required on stage changes; flagged elsewhere |
| "Entering qualified" when stages are skipped | Reaching Qualified or any later stage counts |
| "Genuine contact" | Any person-logged call, message, meeting or reply. Notes never count. Answered calls and replies are also stored separately |
| p8 "model-assisted calibration" | A statistical comparison of past outcomes, not a language model. Needs 20 converted and 20 lost |

## 4. Requirements

Status key: **T** tested (see section 1 for scope) · **B** built, not exercised · **P** needs a provider or live service.
Paths are under `backend/src/` unless they start with `src/`. "Test" names the acceptance check; only T rows have passed it.

| Requirement (source) | Files | Acceptance test | Status |
|---|---|---|---|
| Token verification (p4, p12, p14, p16) | `auth/` | Missing, forged, expired, revoked rejected | T |
| Server-side membership and tenant isolation (p4, p14, p16, p19) | `workspace/`, `data/store.ts`, `policy/` | Second workspace cannot read or change by ID or header | T (core lead routes); B (later routes) |
| Direct Firestore denial (§2, §10) | `../../firestore.rules` | Browser cannot touch API collections | T |
| Roles, grants, support policy, `sales_user` (p5, §4) | `policy/`, rules, `src/types` | Role boundaries | T |
| Validation, error codes, CORS, Helmet, limits, redaction (p11, p12, p14) | `bootstrap.ts`, `common/` | Protected fields, bad JSON, oversize, origins | T; rate limits and log redaction B |
| Cursor pagination, OpenAPI (p12) | `common/pagination.ts`, `openapi.ts` | Stable paging; schemas published | OpenAPI T; paging B |
| Lead CRUD, search, filters, archive (p5, p9, p10) | `leads/` | CRUD and recovery | Create, archive, restore T; update, search and filters mostly B |
| Assignment, atomic claim, round-robin, capacity (p5, §9) | `leads/leads.service.ts`, `assignment.service.ts` | One claim winner; limits hold | Claim T; routing B |
| Stages, qualification, loss reasons, reopen (p6, §6) | `leads/stages.ts` | Evidence enforced; history kept | T |
| Activities and follow-ups (p6, p9, p12) | `leads/engagement.service.ts` | Next follow-up is earliest pending | T (reschedule, complete); reminders B |
| Website, partner, signed intake (p13) | `intake/` | One lead per redelivery | T |
| Duplicates and reviewed merge (p7, p10, §5) | `leads/duplicates.service.ts` | No silent merge; opt-outs kept; resumable | Opt-out carry-over T; review and merge B |
| Idempotent conversion (p6, p16, §5) | `leads/conversion.service.ts` | Concurrent calls give one Client | T (see the intermittent-failure note) |
| Deterministic score (p8) | `leads/scoring.ts` | Weights total 100; versioned | B |
| Seven starter rules, simulation, versions, pause, replay (p7, §7) | `automation/` | Replay repeats no effect; loops stopped | B |
| Outbox, leases, backoff, dead state, health (p7, §3, §11) | `jobs/` | Crash after first effect, then recover | B |
| In-app notifications, digest, assignment email (p13) | `notifications/`, `comms/inbound.service.ts` | No repeat on replay | In-app B; email P |
| CSV import with resume and report (p13) | `imports/` | Interrupted import resumes without duplicates | B |
| Dashboard, saved views, export, audit (p9, p14, p15) | `insights/`, `audit/` | Totals reconcile with lists | B |
| All p15 metrics and views (p15, §9) | `insights/reports.service.ts` | Fixture with reopening, two currencies, zero denominator | B |
| Seven AI capabilities, evidence, review, injection handling (p8) | `ai/`, `comms/drafts.service.ts` | Unknown stays unknown; stale detected | P |
| Draft approval, consent, suppression, callbacks, unsubscribe (p13, §8) | `comms/` | Opt-out after approval blocks send | B; sending P |
| Provider key off the browser (p4, p19) | `ai/assistant.service.ts`, `src/features/assistant` | No key or endpoint in bundle | T (bundle scan) |
| Retention (p14) | `jobs/maintenance.service.ts` | Nothing deleted without sign-off | B |
| Screens (p9) | `src/features/leads`, `src/features/automations` | Loading, empty, error, denied, offline; keyboard; mobile | B |
| Bulk operations (§9) | `advanced/advanced.service.ts` | Per-item permission, partial failure, resume | B |
| Custom pipelines (§9) | same | Old stage references stay valid | B |
| Multi-step sequences (§9) | `advanced/sequences.service.ts` | Stops on reply, opt-out, closure | B |
| Fuzzy matching (§9) | `advanced/analysis.ts` | Ranked, explained, human decision | B |
| Score calibration and rollback (§9) | `advanced/` | Reviewed, versioned, reversible | B |
| Scheduled research (§9) | same | Approved scope and limits | P |
| Sequence recommendations (§9) | `advanced/sequences.service.ts` | Respects consent; user enrolls | B |
| Landing-page builder (§9) | `advanced/`, `src/features/leads/PublicLandingPage.tsx` | Published page attributes its lead | B |
| Multi-touch attribution (§9) | `advanced/analysis.ts` | Credit equals conversions | B |

For each advanced increment, the required workflow, permission and historical-data checks (§9) are all still outstanding.

## 5. Known limits

- Search matches the **start** of the full contact name or company, or an exact email or phone. It does not match a word in the middle.
- Reports read up to 10,000 leads and say when they are truncated. Exports stop at 10,000 rows.
- Retention removes at most 300 records per category per workspace per day.
- There are 90 composite indexes. Combined `array-contains` search and filters may need more: run each filter combination on staging and add any index Firestore asks for.
- The app's existing fixed-width sidebar was not changed; check phone layouts.
- Dependency audit (production): 8 moderate (`uuid` via `firebase-admin`; the fix is a major upgrade) and 1 high (`zod`, hoisted from the dev tool `firebase-tools`; the Anthropic SDK lists it as a peer and this code does not use it). Re-check with a production-only install.
- The local emulator warns that `firebase-tools` 15 will need Java 21.

## 6. Running it locally

Needs Node 22+ and Java 17+.

Commands are for Windows PowerShell, which does not accept `&&`. Start each terminal in the project root.

Terminal 1, emulators:

```powershell
cd backend
npm install
npm run emulators
```

Create `backend/.env` from `.env.example` with `FIREBASE_PROJECT_ID=demo-poeagecrm` and both emulator host lines uncommented.

Terminal 2, API on port 3001 (docs at `/api/v1/docs`):

```powershell
cd backend
npm run build
npm start
```

Terminal 3, worker. Without it, no reminders, rules or imports run:

```powershell
cd backend
npm run start:worker
```

Terminal 4, frontend, with `VITE_USE_EMULATORS=true` in `.env.local`:

```powershell
npm run dev
```

Tests: stop the terminal 1 emulators first (the tests start their own on the same ports), then run `cd backend; npm run test:emulator`.

## 7. Release gates (p19)

All are **open** unless noted.

- [x] The three existing suites pass on the current build (30/30)
- [ ] Confirm on staging that simultaneous conversions never return a server error
- [ ] Add worker crash and replay, import resume, merge, consent race, report fixture and advanced-feature tests
- [ ] Walk every screen in a browser: sign-in, sign-out, verification, invitation (including Sales), workspace setup, Clients, converted Client detail, Contacts, Projects, Tasks, invoices, HRM, attendance, dashboard, protected routes
- [ ] Verify empty, denied, loading, error, offline, keyboard and phone behaviour
- [ ] Deploy indexes to staging and exercise every filter, report and worker query
- [ ] Review and deploy the rules to staging
- [ ] Sign off the section 3 decisions
- [ ] Live-verify the AI provider; choose, implement and live-verify any messaging provider
- [ ] Performance run with representative data
- [ ] Set up monitoring; rehearse worker recovery, backup restore and rollback
- [x] No destructive Client migration: the legacy Client shape is unchanged
- [x] No provider secret in the frontend bundle (re-scan each release)
- [x] Schemas are typed and published in OpenAPI

## 8. Rollout, rollback and recovery

None of this has been rehearsed.

**Production settings.** Backend: see `backend/.env.example`; set `NODE_ENV=production`, exact `CORS_ORIGINS`, `PUBLIC_API_URL` and a random `UNSUBSCRIBE_SECRET`; use the platform's service account or a key stored outside Git; set `TRUST_PROXY=true` behind a proxy. **Frontend: set `VITE_API_BASE_URL` before building**, otherwise the build points at `localhost`.

**Rollout order**
1. `firebase deploy --only firestore:indexes` on staging; wait until every index is ready.
2. `firebase deploy --only firestore:rules` on staging; repeat the section 7 role checks.
3. Deploy the API, then the worker as a separate always-on process (or run `node dist/worker.js --once` every minute from a scheduler).
4. Enable one test workspace. Watch Automation center → Health: queue lag, retry backlog, terminal failures.
5. Pilot core lead handling, then widen. Enable AI, then customer delivery, as separate later steps.

**Rollback**
1. Disable intake forms and landing pages. Disable automation rules.
2. Stop the worker. Pending jobs stay in `leadJobs` and are not lost.
3. Turn off outbound channels, AI and advanced features.
4. Redeploy the previous frontend and API. Keep lead data and history; delete nothing.
5. Rules: keep the new file, or restore the previous one from Git. The previous file could not be tested on the emulator.

**Recovery after a worker crash.** Restart it: expired leases are reclaimed, and effect markers stop completed automation actions from repeating. A delivery interrupted mid-send becomes `uncertain`. **Check the provider's records and reconcile it before any retry.** Replay a failed run only from its run history.

**Restore from backup.** Export with `gcloud firestore export gs://<bucket>/<prefix>`. Import into an **isolated** project with `gcloud firestore import gs://<bucket>/<prefix> --project=<isolated-project>`. Before reopening writes, check: members and access per workspace; lead and Client counts; every `convertedClientId` points to a Client in the same workspace; pending and leased `leadJobs` are expected (disable channels first so old sends cannot go out); suppression records are present.
