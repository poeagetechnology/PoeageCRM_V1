# PoeageCRM Lead Automation: current feature audit

Audit date: 2026-11-30. Authority: `Poeage_CRM_Full_Lead_Automation_Specification.pdf` (19 pages, read from the attachment; no fallback used).

## Baseline

| Item | Value |
|---|---|
| Branch / commit | `main` / `e23c5d0` ("without integretion") |
| Active application | `src/main.tsx` → `src/App.tsx` (Vite); API `backend/src/main.ts`; worker `backend/src/worker.ts` |
| Second folder `PoeageCRM_V1-main/` | Contained no files at the previous audit; not part of the active app |
| Uncommitted | `backend/package.json`, `backend/scripts/run-tests.js` (modified); `backend/scripts/e2e-vite.mjs`, `backend/test/e2e/` (untracked) |
| Dependence on uncommitted code | All application code is committed. Browser evidence and the status of QA-04 depend on the uncommitted browser test |

## A. Owner verdict

**PDF-la ketta ella features-um indha project-la ippo irukka? → No (illa).**

Perumbaalaana features irukku: 210 requirements-la **174 Present (83%)**, 27 Partial, 2 Missing, 7 Undetermined. Full-aa illaadhadhukku mukkiya kaaranangal:

- Lead merge, customer reply, message send, illa AI suggestion accept panna apparam, andha lead "inactive" nu thirumba flag aagaadhu.
- Real Email / WhatsApp provider connect pannala; customer-ku message poga mudiyaadhu.
- Pipeline board-la oru stage-ku 50 leads mattum theriyum.
- Sales user-ku sequences / recommendations screen-la theriyaadhu.
- Unit test, performance test illa. Staging check-um business / legal sign-off-um confirm pannala.

**Core lead → Client journey velai seiyudha? → Aama, local emulator-la.** Headless Edge browser-la innaiku test panninen: website enquiry → automatic assignment → contact log → follow-up complete → Won → conversion request → approval → existing CRM-la sariyaana Client page open. Manual claim thaniyaa pass. Live / staging project-la verify pannala; real AI key-um use pannala.

## B. Counts

| Group | Present | Partial | Missing | Undetermined | Total |
|---|---|---|---|---|---|
| User-facing features | 94 | 18 | 0 | 0 | 112 |
| Technical, QA and release | 80 | 9 | 2 | 7 | 98 |
| **All** | **174** | **27** | **2** | **7** | **210** |

| Scope | Present | Partial | Missing | Undetermined | Total |
|---|---|---|---|---|---|
| MVP (M) | 101 | 8 | 0 | 4 | 113 |
| Beta (B) | 12 | 2 | 0 | 0 | 14 |
| Advanced (A) | 6 | 4 | 0 | 0 | 10 |
| Not identified by PDF (–) | 55 | 13 | 2 | 3 | 73 |

Scope rule: M = page 5 MVP column and page 17 release boundary (including regression tests); B = AI research and drafting (page 17); A = page 5 "Later release".

**Group rule.** User-facing = RP, LC, CF, WF, TR, SA, AI-01–09, AI-12–14, UX, IN-01–09, IN-11–12, SE-02, KP, AD. Everything else is technical, QA or release.

**Inventory change: 206 → 210.** Added QA-15 to QA-18, the four page-16 regression-checklist items that were previously folded into QA-04 and QA-08. Nothing was removed, split or found counted twice.

## C. What is missing or incomplete

### User-facing (18 partial)

| IDs | Scope | What a user can do today | What the user cannot do or does not get |
|---|---|---|---|
| TR-05, SA-05 | M | Quiet leads get a review task after normal activity | After a merge, customer reply, sent message or accepted AI field, the lead is never raised as stale again until a person logs further activity |
| UX-05 | M | See stage columns and move cards | See more than 50 leads in one stage |
| IN-01 | M | Create website forms and capture enquiries | Rely on required consent: editing the form can blank its consent text while consent stays "required" |
| WF-04 | M | See run history, outcome, errors | See correct attempt counts: a successful run shows 0 attempts |
| AI-01, UX-07 | B | Run research, accept or reject fields with sources | Open source links for the summary and sector |
| KP-01 | – | See new-lead report that excludes API-flagged test leads | Mark a test lead from any screen; dashboard totals include test leads |
| KP-16 | – | See accepted-or-edited, rejected and inaccurate AI counts | See accepted and edited separately |
| UX-11 | – | Use labelled fields | Rely on dialogs for keyboard use: no dialog role, focus trap, Escape or close label (code review) |
| UX-13 | – | Use the app on a wide screen | Get a phone layout: the sidebar has a fixed width (code review) |
| IN-06 | – | Draft, approve and queue email logic | Send any email: no provider is connected |
| IN-07 | – | Define templates and opt-in | Send any WhatsApp message |
| IN-12 | – | Set digest and assignment-email preferences | Receive those emails |
| AD-02 | A | Define pipelines and set a sub-stage on a lead | See custom stages as board columns |
| AD-04 | A | Admins and reviewers can define and enrol sequences | Sales users cannot see enrol controls; nobody can cancel an enrolment on screen |
| AD-08 | A | Reviewers see recommended next step | Sales users see no recommendation |
| AD-10 | A | View attribution reports | Record later touches from any screen |

### Technical, QA and release (9 partial, 2 missing)

| ID | Status | Scope | Available today | Gap |
|---|---|---|---|---|
| QA-01 | Partial | M | Core cross-workspace denial tests | Later routes have no repository test (temporary probe: 37 attempts denied) |
| QA-02 | Partial | M | Duplicate-delivery tests | No loop-guard test in the repository |
| QA-04 | Partial | M | Uncommitted browser journey test | No regression smoke for existing modules; one run today hung after all 11 steps passed |
| BL-07 | Partial | – | Separate service and documented settings | No deployment configuration; not deployed |
| BE-14 | Partial | – | Some frontend types | Lead data typed as `any` |
| SE-03 | Partial | – | Retention for research, imports, deliveries, jobs | No stale-lead or activity retention |
| QA-09 | Partial | – | Types and request schemas | Stored record schemas not published |
| QA-10 | Partial | – | Backup and rollback notes | Little monitoring; nothing rehearsed |
| QA-12 | Partial | – | Index file | No sample API requests |
| QA-03 | Missing | – | Integration tests only | No unit tests (searched `backend/test`, `src`) |
| QA-05 | Missing | – | Temporary 600-lead check only | No performance test (searched tracked files for perf, k6) |

### Undetermined (7)

| ID | Scope | Needed to settle |
|---|---|---|
| SE-01 | – | Business review that each collected field is necessary |
| SE-04 | – | Evidence of privacy, consent and messaging-policy review |
| QA-13 | – | Signed-off policies in the real workspace |
| QA-15 | M | Run email verification and invitation acceptance (sign-in and sign-out passed) |
| QA-16 | M | Run workspace setup and check role display (membership rules passed) |
| QA-17 | M | Run Clients list, contacts and project links (converted Client detail passed) |
| QA-18 | M | Run projects, tasks, invoices, attendance and dashboard screens (permission rules passed) |

## PDF coverage index

| Page | Content | Rows |
|---|---|---|
| 1 | Cover; "validate business rules" | BL-01, QA-13 |
| 2 | Document guide, context only | – |
| 3 | Summary, repeats later pages | BL-01, BL-02, AI-03, CF-06 |
| 4 | Baseline, architecture | BL |
| 5 | Scope, roles | RP, CF, AD |
| 6 | Lifecycle, qualification | LC, CF |
| 7 | Workflow engine | WF, TR, SA |
| 8 | AI | AI |
| 9 | Screens, UX | UX |
| 10 | Data, indexes | DM, IX |
| 11 | Backend | BE |
| 12 | REST API | API, BE-14 |
| 13 | Integrations | IN |
| 14 | Security, privacy | BE, SE |
| 15 | Analytics | KP |
| 16 | Acceptance, regression | QA, repeats feature rows |
| 17 | Roadmap, release boundary (estimates and risks are context) | QA-13, scope rule |
| 18 | Prompts, mostly repeats | AI-16, QA-02, QA-11, QA-12 |
| 19 | Release checklist, mostly repeats | QA-09, QA-10, QA-14 |

## D. Complete checklist

**Status:** Present, Partial, Missing, Undet.
**Verification:** B = browser verified; E = API/worker/emulator verified; S = provider stub verified; C = code inspection only; F = runtime failed; U = blocked or untested. All B, E, S and F results are from this audit.
**Tests:** `T:` repository test in `backend/test/integration/`; `e2e` = `backend/test/e2e/lead-journey.test.ts`; `A01`–`F08` = temporary probes run during this audit (kept outside the repository).
**Paths:** `b/` = `backend/src/`, `f/` = `src/features/`. LS, LD, LT, CV, DU, EN, ST, SC, LC = `b/leads/` leads.service, lead-domain, lead.types, conversion.service, duplicates.service, engagement.service, stages, scoring, leads.controller. AE, RS, RT, SR = `b/automation/` engine, rules.service, rule.types, starter-rules. JH, JR, MT = `b/jobs/` job-handlers, job-runner, maintenance.service. PM = `b/policy/permissions`; AG = `b/auth/auth.guard`; BS = `b/bootstrap`. RSV, AV0 = `b/ai/` research.service, ai-validation. DR, IB, CA = `b/comms/` drafts.service, inbound.service, channel.adapter. IM = `b/imports/imports.service`; IT = `b/intake/intake.service`; DB, RP = `b/insights/` dashboard.service, reports.service; SS = `b/settings/settings.service`; AV, SQ = `b/advanced/` advanced.service, sequences.service. Det, List, Pipe, Assist, Rep = `f/leads/` LeadDetailPage, LeadListPage, PipelinePage, LeadAssistPanels, LeadReportsPage. Auto = `f/automations/AutomationCenterPage`. IX = `firestore.indexes.json`; HO = `docs/LEAD_AUTOMATION_HANDOFF.md`.

| ID | PDF page | Requirement | Scope | Implementation status | Verification evidence | File:line or test | Exact gap |
|---|---|---|---|---|---|---|---|
| BL-01 | 1,3,4,17,19 | Module added; existing CRM kept | M | Present | C | src/App.tsx:109-140 | Legacy screens: see QA-17/18 |
| BL-02 | 3,4,11,19 | NestJS only for new module | M | Present | E | b/api.module.ts:29 | – |
| BL-03 | 4,10,19 | Separate Lead; Client unchanged | M | Present | B,E | LT:68; CV:146; e2e | – |
| BL-04 | 4,12 | Firebase ID token as Bearer | M | Present | B,E | src/lib/api.ts:45; AG:30 | – |
| BL-05 | 4 | Admin SDK server-only | M | Present | C | b/firebase/firebase.ts:16 | – |
| BL-06 | 4,14,18,19 | AI keys not in browser | M | Present | E,C | b/core.module.ts:27; bundle scan 0 matches | – |
| BL-07 | 4 | Separate deployment, managed secrets | – | Partial | C,U | HO:189 | No deployment config |
| RP-01 | 5 | super_admin under support policy | M | Present | E | PM:67; T:foundation | – |
| RP-02 | 5 | Admin settings, imports, assignment, automations, reports | M | Present | B,E | PM:34; e2e | – |
| RP-03 | 5 | Project manager rights | M | Present | E | PM:36; T:journey | – |
| RP-04 | 5 | Team lead visibility, assignment, coaching | M | Present | E | PM:40; A07,C09 | – |
| RP-05 | 5 | Sales user own work, conversion request | M | Present | B,E | PM:45; e2e | – |
| RP-06 | 5 | Developer/HR/finance denied by default | M | Present | E | PM:46; T:foundation | – |
| RP-07 | 5 | sales_user across types, API, UI, rules | M | Present | B,E | src/types/index.ts:50; firestore.rules:344; T:rules | – |
| LC-01 | 6,10,16 | Eight stages, validated transitions | M | Present | B,E | ST:7; e2e | – |
| LC-02 | 6,14 | Stage history | M | Present | E | LS:575; A08 | – |
| LC-03 | 6 | Owner or unassigned queue | M | Present | B,E | LS:128; e2e claim | – |
| LC-04 | 6 | Next action or reason | M | Present | B,E | ST:92; LS:81 | New leads flagged, not forced |
| LC-05 | 6,12,16,19 | Idempotent conversion | M | Present | E | CV:94; A14 (96 calls), B13 | – |
| LC-06 | 6 | Six loss reasons required | M | Present | E | ST:89; A09 | – |
| LC-07 | 6 | Reopen keeps loss history | M | Present | E | LS:554; T:journey | – |
| LC-08 | 6 | Qualification checklist; no invented budget | M | Present | B,E | ST:63; LS:575; T:partial-updates | – |
| CF-01 | 5,16,19 | Lead create, read, update, archive | M | Present | E | LS:208,418,671 | – |
| CF-02 | 5,12 | Manual assignment and claim | M | Present | B,E | LS:495,522; e2e | – |
| CF-03 | 5,6,16,19 | Follow-ups, due/overdue, timezone | M | Present | B,E | EN:72,93; A04 | – |
| CF-04 | 5,17 | Basic assignment rules | M | Present | B,E | AE:200; e2e | – |
| CF-05 | 9,17,19 | Activity logging and timeline | M | Present | B,E | EN:34,63; e2e | – |
| CF-06 | 1,3,12,19 | Convert or link to existing Client | M | Present | B,E | CV:77,264; e2e | – |
| CF-07 | 5,7,16,19 | Duplicates and reviewed merge | M | Present | E | LD:123; DU:139; A05,A06 | – |
| CF-08 | 5 | Source and campaign attribution | M | Present | E | LS:380; A10 | – |
| WF-01 | 7 | Trigger, conditions, actions | M | Present | E | RT:39; AE:193; B21 | – |
| WF-02 | 7 | Delayed or due-time actions | M | Present | E | AE:327; B17 | – |
| WF-03 | 7,16,19 | One run per event, limits, loop guard | M | Present | E | AE:55,70; B03,B07 | – |
| WF-04 | 7,10 | Persisted run incl. attempts and audit | M | Partial | E,F | AE:80; B19 fails | Successful run stores attempts 0 |
| WF-05 | 7 | Queue and worker | M | Present | B,E | JR:91; A01 | – |
| WF-06 | 7,16,19 | Retries, backoff, dead state | M | Present | E | JR:12; B18,B20 | – |
| WF-07 | 7 | Versioned rules | M | Present | B,E | RS:92,117; B16 | No version-history screen (not required) |
| WF-08 | 7,9,12 | Enable, pause, disable | M | Present | B,E | RS:92; e2e; F01-F03 | – |
| WF-09 | 7,9 | Test-run without side effects | M | Present | E | RS:126; B04 | – |
| TR-01 | 7 | lead.created | M | Present | B,E | LS:386 | – |
| TR-02 | 7 | lead.assigned | M | Present | E | LD:270; B15 | – |
| TR-03 | 7 | lead.status_changed | M | Present | E | LS:664; B15 | – |
| TR-04 | 7,18 | lead.follow_up_due | M | Present | E | JH:124; B06 | – |
| TR-05 | 7 | lead.inactive | M | Partial | E,F | JH:153; DU:268; IB:124; DR:330; RSV:313; B10,B11,D04,D05 fail | Not rescheduled on those four paths |
| TR-06 | 7 | lead.converted | M | Present | E | CV:175; B15 | – |
| TR-07 | 7 | lead.duplicate_detected | M | Present | E | LD:180; B14 | – |
| SA-01 | 7 | New web enquiry | M | Present | B,E | SR:9; e2e; B02 | Needs a routing strategy to assign |
| SA-02 | 7 | High-priority lead | M | Present | E | SR:20; B08 | – |
| SA-03 | 7 | No first response | M | Present | E | SR:31; B05 | – |
| SA-04 | 7 | Proposal follow-up | M | Present | E | SR:42; B07 | – |
| SA-05 | 7 | Stale lead | M | Partial | E,F | SR:52; B09 pass, B10/B11 fail | See TR-05 |
| SA-06 | 7 | Won lead | M | Present | E | SR:62; B12 | – |
| SA-07 | 7 | Possible duplicate | M | Present | E | SR:69; B14 | Team lead notified only if the lead has an owner |
| AI-01 | 5,8 | Research: summary, sector, needs, source links | B | Partial | S,C,U | RSV:114; Assist:57-58 | No links for summary/sector; live provider untested |
| AI-02 | 8 | Profile enrichment | B | Present | S,U | RSV:114; D03 | Live provider untested |
| AI-03 | 3,5,8 | Score, components, missing info | M | Present | E | SC:93; A11 | – |
| AI-04 | 8 | Qualification copilot | – | Present | S,U | RSV; D07 | Live untested |
| AI-05 | 5,8 | Editable outreach draft | B | Present | S,U | DR:154; D08 | Live untested |
| AI-06 | 8 | Meeting summary | – | Present | S,U | RSV; D07 | Live untested |
| AI-07 | 8 | Pipeline insight | – | Present | S,U | RSV; D07 | Live untested |
| AI-08 | 8,19 | Configurable score weights | M | Present | E | b/settings/settings.defaults.ts:15; A11 | Fit targets start empty |
| AI-09 | 8 | Score bands | M | Present | C | SC:22 | – |
| AI-10 | 8 | Approved sources; no scraping/guessing | B | Present | C | RSV:41; AV0:45 | – |
| AI-11 | 8,16,19 | URL, time, provenance, confidence | B | Present | S | RSV:155; D03 | – |
| AI-12 | 8,16 | Unsupported facts not found | B | Present | S | AV0:39; D03 | Real model behaviour untested |
| AI-13 | 8,16,19 | Approval before send; suppression | B | Present | S,E | DR:61,262; D09,D10 | – |
| AI-14 | 6,9,19 | Unverified until accepted | B | Present | S,C | Assist:32; D03 | – |
| AI-15 | 8,18 | Tenant-authorized context, server keys | B | Present | S,E | RSV:99; D07,E10 | – |
| AI-16 | 18 | Prompt-injection handling | B | Present | C | AV0:13 | No adversarial test |
| UX-01 | 9 | Lead dashboard | – | Present | C,E | f/leads/LeadDashboardPage.tsx:35; C06 (API) | Screen not run |
| UX-02 | 9 | Lead list | M | Present | C,E | List:15; A03 (API) | Prefix search only |
| UX-03 | 9 | Lead detail | M | Present | B | Det:26; e2e | – |
| UX-04 | 9 | Create/edit with duplicate warning | M | Present | C,E | f/leads/LeadForm.tsx:19; A05 (API) | Edit cannot change source |
| UX-05 | 5,9 | Pipeline board | M | Partial | C | Pipe:12 | 50 cards per stage |
| UX-06 | 9 | Automation center | M | Present | B,C | Auto:122; e2e | Builder, history, errors not run in browser |
| UX-07 | 9 | Research panel | B | Partial | C | Assist:57-58 | Missing source links |
| UX-08 | 9 | Settings screen | – | Present | B,C | f/leads/LeadSettingsPage.tsx:58; e2e (assignment, forms) | Other tabs not run |
| UX-09 | 9 | Detail header, next action, tabs, actions | M | Present | B,C | Det:51-129; e2e | – |
| UX-10 | 9 | Loading, empty, error, denied, offline | – | Present | C | f/leads/shared.tsx:109 | Not run in browser |
| UX-11 | 9 | Keyboard and accessible labels | – | Partial | C | src/components/ui/index.tsx:134-146 | Dialog accessibility |
| UX-12 | 9 | Confirm destructive actions, merge, conversion | – | Present | B,C | f/leads/shared.tsx:134; e2e | Merge confirm not run |
| UX-13 | 16 | Responsive layout | – | Partial | C | src/components/Sidebar.tsx:105 | Fixed sidebar |
| DM-01 | 10 | workspaceId server-set | M | Present | E | LS:308; T:foundation | – |
| DM-02 | 10 | name, company | M | Present | E | LT:70-71 | – |
| DM-03 | 10 | Normalized email, phone | M | Present | E | LD:199; A05 | – |
| DM-04 | 10 | website, industry | M | Present | E | LT:75-76 | – |
| DM-05 | 10 | source, sourceDetail | M | Present | E | LT:79-80 | – |
| DM-06 | 10 | campaignId | M | Present | E | LT:81 | – |
| DM-07 | 10 | status enum | M | Present | E | LT:82 | – |
| DM-08 | 10 | priority, score | M | Present | E | LT:87-88 | – |
| DM-09 | 10 | scoreVersion | M | Present | E | LT:89; A11 | – |
| DM-10 | 10 | estimatedValue, currency | – | Present | E | LT:91-92; C08 | – |
| DM-11 | 10 | assignedTo | M | Present | B,E | LT:93 | – |
| DM-12 | 10 | nextFollowUpAt, lastContactedAt | M | Present | E | LT:94,96 | – |
| DM-13 | 10 | consentStatus, preferredChannel | – | Present | E | LT:106-107 | – |
| DM-14 | 10 | notes | M | Present | E | LT:108 | – |
| DM-15 | 10 | convertedClientId | M | Present | B,E | LT:117 | – |
| DM-16 | 10 | Audit fields; Timestamp and ISO | M | Present | E | LT:144-146; A02 | – |
| DM-17 | 10 | leadActivities | M | Present | E | LD:69 | Merge re-parents events |
| DM-18 | 10 | leadFollowUps | M | Present | E | LT:173 | – |
| DM-19 | 10 | leadAutomationRules | M | Present | E | RT:39 | – |
| DM-20 | 10 | leadAutomationRuns | M | Present | E | RT:68 | See WF-04 |
| DM-21 | 10 | leadSources | – | Present | C | SS:240 | Editing not run |
| DM-22 | 10 | leadResearch | B | Present | S | RSV:83; D03 | – |
| DM-23 | 10 | leadSuppression minimal data | – | Present | E | LS:710; T:journey | – |
| DM-24 | 7,10 | Matching and history-preserving merge | M | Present | E | LD:123; DU:139; A06 | – |
| IX-01 | 10 | status + updatedAt index | – | Present | C,U | IX:346 | Deployed index unverified |
| IX-02 | 10 | assignedTo + status | – | Present | C,U | IX:640 | Relies on index merging; unverified |
| IX-03 | 10 | nextFollowUpAt + status | – | Present | C,U | IX:430 | Unverified on staging |
| IX-04 | 10 | source + createdAt | – | Present | C,U | IX:458 | Unverified on staging |
| IX-05 | 10 | score index | – | Present | C,U | IX:668 | Unverified on staging |
| BE-01 | 11 | Domain modules and DTOs | – | Present | C | b/domain.module.ts | Layout differs slightly |
| BE-02 | 11,14,16,19 | Token verification | M | Present | E | AG:35; T:foundation | – |
| BE-03 | 4,11,12,14,19 | Server-side membership | M | Present | E | b/workspace/membership.service.ts:30; T:foundation | – |
| BE-04 | 11,14,16 | Role checks | M | Present | E | AG:47; b/policy/actor.ts:61 | One combined guard |
| BE-05 | 4,14,16,19 | Tenant isolation and rules | M | Present | E | b/data/store.ts:22; T:rules; E10 | – |
| BE-06 | 4,11,19 | No secrets in Git | M | Present | C | .gitignore:45-52 | – |
| BE-07 | 11,14 | Audit trail | – | Present | E | b/audit/audit.service.ts:20; C05 | – |
| BE-08 | 11 | Strict validation | – | Present | E | BS:36 | – |
| BE-09 | 11 | CORS, Helmet, size limits | – | Present | E | BS:84-122; T:foundation | – |
| BE-10 | 11,14 | Redacted logs, request IDs | – | Present | E | b/common/logger.ts:15; C13 | – |
| BE-11 | 11,14 | Rate limiting | M | Present | E | b/api.module.ts:35; C12 | Only intake exercised |
| BE-12 | 11 | No raw errors | – | Present | C | b/common/exception.filter.ts:22 | – |
| BE-13 | 11,12 | Health and Swagger | – | Present | E | b/health/health.controller.ts:16; C14 | – |
| BE-14 | 12 | DTOs aligned with frontend types | – | Partial | C | f/leads/shared.tsx:29 | `any` |
| API-01 | 12 | GET /auth/me | M | Present | B,E | b/settings/settings.controller.ts:15 | – |
| API-02 | 12 | GET /leads | M | Present | E | LC:30 | – |
| API-03 | 12 | POST /leads | M | Present | E | LC:41 | – |
| API-04 | 12 | GET /leads/:id | M | Present | B,E | LC:50 | – |
| API-05 | 12 | PATCH /leads/:id | M | Present | E | LC:56; LS:418; T:partial-updates | – |
| API-06 | 12 | assign | M | Present | E | LC:62 | – |
| API-07 | 12 | status | M | Present | B,E | LC:74 | – |
| API-08 | 12 | POST activities | M | Present | B,E | LC:122 | – |
| API-09 | 12 | GET activities | M | Present | E | LC:116 | – |
| API-10 | 12 | POST follow-ups | M | Present | E | LC:134 | – |
| API-11 | 12 | PATCH follow-ups | M | Present | B,E | LC:186 | – |
| API-12 | 12 | convert | M | Present | E | LC:146 | – |
| API-13 | 12 | ai/research | B | Present | S,U | b/ai/ai.controller.ts:35 | Live untested |
| API-14 | 12 | ai/draft | B | Present | S,U | b/ai/ai.controller.ts:71 | Live untested |
| API-15 | 12 | dashboard summary | – | Present | E | b/insights/insights.controller.ts:40 | – |
| API-16 | 12 | GET/POST rules | M | Present | B,E | b/automation/automation.controller.ts:13,19 | – |
| API-17 | 12 | PATCH rule | M | Present | B,E | b/automation/automation.controller.ts:31; T:partial-updates | – |
| API-18 | 12 | GET runs | M | Present | E | b/automation/automation.controller.ts:49 | – |
| API-19 | 12 | Stable error codes | – | Present | E | b/common/errors.ts:1 | – |
| API-20 | 9,12,16 | Cursor pagination | – | Present | E | b/common/pagination.ts:90; A03,C15 | – |
| API-21 | 11,12 | Idempotency keys | M | Present | E | b/common/idempotency.service.ts:20 | – |
| IN-01 | 5,13 | Website form, consent capture | M | Partial | B,E,F | IT:123,159; e2e; F07 fails | Consent text can be blanked |
| IN-02 | 13 | Manual entry | M | Present | E | LS:208 | – |
| IN-03 | 13 | CSV import workflow | – | Present | E | IM:87,213; C01-C03 | Screen not run |
| IN-04 | 13 | Referral/partner notice | – | Present | E | IT; A13 | – |
| IN-05 | 13 | Ad campaigns by API or import | – | Present | C | IM:23 | Import only |
| IN-06 | 13 | Email provider | – | Partial | S,U | CA:28 | No provider |
| IN-07 | 13 | WhatsApp | – | Partial | S,U | CA:39 | No provider |
| IN-08 | 13 | Import report | – | Present | E | IM:288; C02 | – |
| IN-09 | 13 | Resumable import | – | Present | E | IM:231; C02 | – |
| IN-10 | 13 | No guessed data | – | Present | C | IM:87 | – |
| IN-11 | 13 | In-app notifications | – | Present | B,E | JH:89; B23,B24 | – |
| IN-12 | 13 | Email notifications | – | Partial | S,U | IB:171,179; D14 | No provider |
| IN-13 | 13 | Notification dedupe | – | Present | B,E | b/notifications/notify.ts:24; B03 | – |
| SE-01 | 14 | Data minimization | – | Undet | U | b/leads/lead.dto.ts | Business review |
| SE-02 | 10,14,19 | Consent and opt-out | – | Present | E | LS:710; IB:140; D09,D12 | – |
| SE-03 | 14 | Retention rules | – | Partial | E,C | MT:66; C11 | Leads, activities not covered |
| SE-04 | 14 | Privacy/legal review | – | Undet | U | HO:57 | Evidence needed |
| KP-01 | 13,15 | New leads excluding test records | – | Partial | E,F | RP:70; DB:67; C08 pass, C07 fails | No screen flag; dashboard counts include tests |
| KP-02 | 15 | Contact rate | – | Present | E | RP:83; C08 | – |
| KP-03 | 15 | Qualification rate | – | Present | E | RP:167; C08 | – |
| KP-04 | 15 | Stage conversion | – | Present | C | RP:90 | – |
| KP-05 | 15 | Lead-to-client rate | – | Present | E | RP:82; C08 | – |
| KP-06 | 15 | First response and SLA | – | Present | E | RP:84; C08 | – |
| KP-07 | 15 | Follow-up completion | – | Present | E | RP:137; C08 | – |
| KP-08 | 15 | Source quality | – | Present | E | RP:102; C08 | – |
| KP-09 | 15 | Pipeline value as estimate | – | Present | E | RP:114; C08 | – |
| KP-10 | 15 | Automation success | – | Present | C | RP:142 | Value not asserted |
| KP-11 | 15 | AI acceptance | – | Present | S | RP:150; D03 | – |
| KP-12 | 15 | Workspace overview | – | Present | E | DB:35; C06 | Screen not run |
| KP-13 | 15 | Sales owner view | – | Present | E | DB:43; C06 | Screen not run |
| KP-14 | 15 | Source performance | – | Present | E | RP:106; C08 | – |
| KP-15 | 15 | Automation health | – | Present | E | RS:193; B18 | Screen not run |
| KP-16 | 15 | AI quality view | – | Partial | C | Rep:57 | Combined counts |
| KP-17 | 15 | Cohort explanation | – | Present | E | RP:161 | – |
| KP-18 | 15 | Counts with percentages | – | Present | C | Rep:8 | – |
| KP-19 | 9,15,16 | Permissioned audited export | – | Present | E | DB:99; C04 | – |
| AD-01 | 5 | Bulk operations | A | Present | E,C | AV:67; List:105; E02 | Screen not run |
| AD-02 | 5 | Custom pipelines | A | Partial | E,C | AV:160; Pipe:75; E03 | Board ignores them |
| AD-03 | 5 | Round-robin, capacity | A | Present | E | b/leads/assignment.service.ts:40; A12 | Screen not run |
| AD-04 | 5 | Multi-step sequences | A | Partial | E,C | SQ:95; Det:130; E04 | Sales users, cancel UI |
| AD-05 | 5 | Fuzzy matching | A | Present | E,C | AV:240; E05 | Screen not run |
| AD-06 | 5 | Calibration | A | Present | E,C | AV:271; E06 | Statistical method |
| AD-07 | 5 | Scheduled research | A | Present | S,U | AV:340; E07 | Live untested |
| AD-08 | 5 | Sequence recommendations | A | Partial | E,C | SQ:190; Det:130 | Hidden from sales |
| AD-09 | 5 | Landing-page builder | A | Present | E,C | AV:439; E08 | Screen not run |
| AD-10 | 5 | Multi-touch attribution | A | Partial | E,C | AV:502; E09 | No touch capture screen |
| QA-01 | 16,17,19 | Cross-workspace negative tests | M | Partial | E | T:foundation; E10 | Later routes not in repo |
| QA-02 | 18 | Duplicate-delivery and loop tests | M | Partial | E,C | T:partial-updates; e2e replay | No loop test |
| QA-03 | 16,18,19 | Unit tests | – | Missing | C | backend/scripts/run-tests.js:7; no test/unit | Add |
| QA-04 | 16,17,19 | End-to-end and regression smoke | M | Partial | B,C | e2e (uncommitted) | No legacy smoke; one teardown hang |
| QA-05 | 16 | Performance test | – | Missing | C | Searched tracked files | Only temporary C15 |
| QA-06 | 16,19 | Builds and lint | – | Present | E | lint, tsc, vite build, backend typecheck | – |
| QA-07 | 16 | Auth, journey, conversion tests | M | Present | E | T:journey, foundation | – |
| QA-08 | 16,19 | Legacy permission regression | M | Present | E | T:rules | – |
| QA-09 | 19 | Schemas documented | – | Partial | C | b/openapi.ts | Request DTOs only |
| QA-10 | 19 | Monitoring, backup, rollback docs | – | Partial | C | HO:185-207 | Monitoring thin, unrehearsed |
| QA-11 | 18 | Deployment docs, env, checklist | – | Present | C | HO:127-205 | – |
| QA-12 | 18 | Index and sample-request docs | – | Partial | C | IX; searched README, docs | No samples |
| QA-13 | 1,17 | Business decisions signed off | – | Undet | U | SS:223 | Real workspace state |
| QA-14 | 19 | Admins configure stages, scoring, automations | – | Present | B,E | SS:167; RS:92 | – |
| QA-15 | 16 | Regression: sign-in, out, verification, invitation | M | Undet | B,U | src/services/authService.ts; e2e | Verification, invitation not run |
| QA-16 | 16 | Regression: workspace setup, membership, roles | M | Undet | E,U | src/services/workspaceService.ts; T:rules | Setup not run |
| QA-17 | 16 | Regression: Clients, contacts, project links | M | Undet | B,U | f/clients/; e2e | List, contacts, links not run |
| QA-18 | 16 | Regression: projects, tasks, invoices, attendance, dashboard | M | Undet | E,U | T:rules | Screens not run |

## Core journey today

| Step | Result | Evidence |
|---|---|---|
| Capture | Pass (browser) | e2e: enquiry captured |
| Automatic assignment, follow-up, notification | Pass | e2e |
| Contact activity and follow-up | Pass | e2e |
| Won | Pass | e2e |
| Conversion request, approval keeping proposed values | Pass | e2e |
| Open the correct Client in existing CRM | Pass | e2e: route and displayed values asserted |
| Manual claim (separate) | Pass | e2e |
| Rule enable, pause, resume, edit, disable | Pass | e2e |
| Later actions after assignment; partial qualification | Pass (API) | T:partial-updates; B21, F05 |

## E. Changes since the previous audit (4eaec0a → e23c5d0)

| IDs | Old → new | Justification |
|---|---|---|
| WF-07, WF-08, API-17, UX-06, RP-02, QA-14 | Partial → Present | RS:92 keeps omitted fields; e2e rule step; T:partial-updates "rule updates" |
| CF-04, AD-03 | Partial → Present | Rules can be enabled; e2e assignment; A12 |
| SA-01 | Partial → Present | e2e |
| SA-02, 03, 04, 06, 07 | Partial → Present | B08, B05, B07, B12, B14 with normal enabling |
| WF-01 | Partial → Present | AE:193; T:partial-updates; B21 |
| LC-08, API-05 | Partial → Present | LS partial merge; T:partial-updates |
| QA-02, QA-04 | Missing → Partial | New tests (QA-04 test is uncommitted) |
| IN-01 | Present → Partial | Stricter standard: confirmed defect F07 |
| KP-01 | Present → Partial | Stricter standard: C07 and no screen flag |
| WF-04 | Present → Partial | Stricter standard: B19 |
| QA-15–18 | New → Undetermined | Newly separated page-16 items |

Previous: 160 / 39 / 4 / 3 = 206. Current: 174 / 27 / 2 / 7 = 210.

## Commands run in this audit

| Command | Result |
|---|---|
| `npm run lint` | Pass |
| `node_modules/.bin/tsc`; `vite build --outDir <scratch>` | Pass; no provider key pattern in bundle |
| backend `npm run typecheck` | Pass |
| backend `npm run test:emulator` | 43/43 |
| backend `npm run test:e2e` (run 1) | 11/11 steps passed, then the process hung and my 500 s limit ended it (exit 124); cause not identified |
| backend `npm run test:e2e` (run 2) | 11/11, exit 0 |
| Temporary probes A–E (main run) | A 14/14; B 21/24; C 14/15; D 13/15; E01–E09 passed before the time limit |
| Temporary probes E and F (rerun) | E 10/10; F 6/8 |

Probe failures: B10, B11, D04, D05 (inactivity, confirmed); B19 (attempts, confirmed); C07 (test leads, confirmed); F07 (consent text, confirmed). F04 is a probe-setup error, not a product defect: it expected a rule that the now-working F03 had disabled. D04 ran slowly after the 600-lead probe, probably because its jobs came due; the assertion failure is the same.

Writes went only to local emulators with project `demo-poeagecrm`. The runs rebuilt ignored folders `backend/dist` and `backend/dist-test`. No source file was changed; this report is the only new project file.

## Still requires staging, live provider access or owner sign-off

- Staging: Firestore indexes and rules, deployment, backup/restore, rollback, monitoring, performance, existing-module screens.
- Live providers: AI research, drafts and summaries; an email and WhatsApp provider.
- Owner: policy sign-offs, data minimization, privacy and legal review.
