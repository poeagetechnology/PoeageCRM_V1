# Poeage CRM · Lead Automation architecture and implementation plan
**Planning baseline:** 26 November 2026 · Specification v1.0 · Prepared for implementation with Claude Sonnet High Effort. Status: proposed design; functionality and verification described below are planned.

## 1. Delivery contract
Build a workspace-isolated sales journey from intake through assignment, qualification, follow-up, Won and conversion to a Client visible in the existing CRM. Deliver core operations first, AI and outbound integrations as controlled releases, then all advanced features. The source appendix preserves the requirements from all 19 pages, including endpoint rows, field types, example payload, prompts and release checklist. The design decisions below resolve ambiguities for planning; product-owner sign-off is due before implementing those policies.

## 2. Repository integration points observed in the working tree
| Existing location | Finding and implementation consequence |
|---|---|
| package.json, package-lock.json | React 18, Vite, TypeScript, React Router, TanStack Query, Zustand, Firebase, Recharts, @hello-pangea/dnd. Use npm. Existing scripts include dev, build, lint and preview. Add isolated backend and emulator test commands. |
| src/App.tsx, src/components/Sidebar.tsx | Extend the active root application's route tree and sidebar. The checkout also contains a same-named nested directory. Target the root application. |
| src/services/authService.ts, src/hooks/useAuthStore.ts, src/services/workspaceService.ts, src/lib/firebase.ts | Reuse Firebase sign-in. The Firestore service reads the selected workspace from the auth store. Treat selection as a request; resolve membership at the server. |
| firestore.rules | Membership records live at workspaces/{workspaceId}/members/{uid}. Top-level business documents use workspaceId. Keep API-owned collections outside legacy browser-write permissions; prove this with emulator rules tests. |
| src/services/firestoreService.ts, src/features/clients/ClientsPage.tsx, ClientDetailPage.tsx | clientsService uses the top-level clients collection with workspace-scoped queries. A converted Client must have the legacy fields plus workspaceId and render through those pages. |
| src/types/index.ts, src/features/tasks/TasksPage.tsx | Task requires projectId, estimatedHours and spentHours. Use dedicated lead follow-ups before a project exists. Never invent a project to satisfy the Task type. Calendar may project follow-ups from the API with one authoritative completion state. |
| src/types/index.ts | Existing roles are super_admin, admin, project_manager, team_lead, developer, hr and finance. Add sales_user across invitations, types, UI, backend policy and relevant rules together. |
| src/features/assistant/AIAssistant.tsx | Trace existing provider requests before moving them behind the API. Verify existing assistant and new research panel separately. |
| firebase.json, firestore.indexes.json | Add new indexes incrementally and keep frontend hosting separate from API/worker deployment. Existing uncommitted changes include auth, routing, Firebase and package files; integrate with them. |

## 3. Target architecture
```mermaid
flowchart TD
  UI["Existing React CRM"] --> API["NestJS API"]
  Forms["Website and provider callbacks"] --> API
  API --> Auth["Firebase Auth and membership"]
  API --> DB["Firestore records and event outbox"]
  DB --> Worker["Durable worker"]
  Worker --> DB
  Worker --> External["Research and messaging providers"]
  API --> Clients["Existing clients collection"]
```
Proposed frontend: src/features/leads/ with pages, forms, timeline, pipeline and research views; src/features/automations/ for rule editing and run history; one typed API client with Firebase token refresh. Query keys include workspace and access scope. Clear private caches on sign-out or workspace switch.

Proposed backend: backend/src/{auth,workspace,leads,activities,follow-ups,conversion,automation,research,imports,notifications,reports,settings,health}. NestJS Express controllers validate DTOs. Services enforce business invariants. Repositories require workspace and actor context. API and worker share domain services and run as separate processes. Publish OpenAPI beneath /api/v1. Use exact-origin CORS, Helmet, body limits, endpoint-specific throttling, validation whitelist and redacted request IDs. Keep service accounts and provider secrets server-side.

Use Firestore transactions to commit domain changes with an outbox event. Start with Firestore-backed scheduled jobs and a worker that leases bounded batches of due jobs; confirm worker hosting supports recurring execution. Index due time, state and lease expiry. On restart reclaim expired leases. External sends require provider idempotency or reconciliation of uncertain delivery before retry. Record oldest overdue job, retry backlog and terminal failures for operators.

## 4. Product decisions and access
- Fixed canonical stages for core; workspace admins may change display labels/order. Later custom pipelines map business stages to canonical reporting categories.
- Won records agreement. Conversion is separately authorized. Sales users request it; authorized users can combine Won and conversion in one transaction. The Won rule uses the same policy.
- Website intake, attribution, deterministic score, archive and duplicate review belong to core. Ship research and drafts in controlled beta. Gate external sends per workspace and channel.
- Treat an outgoing attempt as first sales response for the proposed SLA. Record answered calls and customer replies separately. Confirm business hours, timezone, holiday handling and SLA target with the owner.
- Platform support requires an approved scoped support policy. Admin manages workspace settings, imports, assignment, automation and reports. Project managers see permitted leads and convert if granted. Team leads see their teams, assign eligible owners and view coaching reports. Sales users see owned leads, log activity, finish follow-ups and request conversion. Developer/HR/finance require explicit grants. Limit unassigned queue access to authorized claimers. Use a transaction to claim.
- Enforce separate permissions for create/edit, archive/restore, claim/assign, transition, merge, export, import, conversion request/approval, research review, draft approval/send, rule edit/replay and settings. Validate workspace, team and record ownership in reads, writes, workers and aggregates.

## 5. Persistence, conversion and query contracts
Use the exact lead profile and seven supporting collections on source page 10. Place new records under workspaces/{id} with server-authoritative workspace scope. Use Firestore Timestamp for new dates and ISO strings over the API. Add archive metadata, qualification answers, no-follow-up reason, loss reason, revision, conversion state and primary follow-up reference. Supplement with outbox/jobs, duplicate decisions, normalized match keys, import jobs/rows, versioned drafts/approvals/deliveries, audit, settings, attribution touches and saved views. Define retention by data class; preserve minimal suppression data under the approved policy.

Lead activities are append-only with typed payloads. Maintain nextFollowUpAt from the earliest pending item after create, reschedule, complete or cancel. Maintain lastContactedAt only for qualifying activity types. Keep original source and campaign when later touches arrive. Merge requires a surviving lead, reviewer, reference remapping, reconciliation of pending jobs and retention of all opt-outs. For large merges use resumable batches with a canonical-record pointer; block incompatible converted leads for review.

Client mapping: name, company, email, phone and industry map to matching fields in src/types/index.ts. Existing Client requires all five strings. If the lead lacks details, prompt the converter for required information or select an authorized existing Client; never invent contact data. Proposed defaults for a new converted Client are status active and onboardingStage onboarded, pending confirmation of existing onboarding semantics. Keep assignedPM optional and validate it separately from sales ownership. Leave totalValue unset unless business policy supplies a confirmed value. Follow the existing clientsService timestamp/storage conventions. In one transaction read the lead, membership and target Client, check prior conversion, create/link Client, set convertedClientId and append conversion activity and outbox. Retry returns the recorded link. Derive the onboarding action key from the conversion event.

Use stable cursor sorting with a document ID tie-breaker. Plan indexes for status/update time, assignee/status, follow-up due/status, source/creation time and score as on p10; add archive, team and pagination variants only for supported queries. Exact normalized email/phone keys serve duplicate lookups; prefix search on normalized name/company serves core search. Publish supported matching semantics. Scope queries before pagination or aggregation.

## 6. Workflow and screen contracts
Stages: New → review and assign; Contacted → record actual attempt/outcome; Qualified → capture need, fit, authority, budget, timing and agreed next step; Proposal → record offer and follow-up; Negotiation → objections and decision; Won → conversion or pending approval; Lost → required reason; Nurture → permitted follow-up. Permit documented forward skips where authorized. Require explicit reopen for Lost, retaining loss history. Archiving removes records from active queues and invalidates pending reminders. Record original stage, new stage, actor, timestamp and reason for every transition.

| Screen | Delivery and acceptance |
|---|---|
| Lead dashboard | Current scope, funnel, due/overdue, unassigned, source mix and owner workload; totals reconcile with filtered lists. |
| Lead list | Cursor pagination, search, filters, saved views, assign, permitted audited export and archive recovery. |
| Lead detail | Header, qualification, score breakdown, activity, notes, next action and owner; tabs for overview, activity, follow-ups, AI research and linked Client. |
| Create/edit | Validate inputs, source, channel permission, assignment and possible duplicates; handle concurrent edits with a revision conflict. |
| Pipeline | Stage columns, accessible keyboard move and drag; backend validates transition and restores previous card on failure. |
| Automation center | Builder, simulation with zero side effects, versions, pause/enable, runs, action outcomes, terminal failures and replay. |
| Research panel | Field-level sources, retrieval time, confidence, stale suggestion detection and accept/edit/reject. |
| Settings | Stages, score weights, hours/SLA, sources, assignment, notification preferences, provider availability and channel controls. |
All screens include loading, empty, error, permission and offline presentation. Confirm archive, merge and conversion with the affected record named.

## 7. API and event implementation
Implement every method and path on p12. Add archive/restore, follow-up list, duplicate resolve/merge, conversion request/decision, research retrieval and field review, draft revision/approval/send, automation simulation/replay, intake endpoint, import preview/confirm/status/report, saved views, settings, export and channel callbacks. Protected requests use Authorization: Bearer <Firebase ID token>. Public intake maps a configured form identifier/signature to its workspace. Exclude protected fields from intake. Define typed DTOs, response shape, permissions, errors, cursor and idempotency policy in OpenAPI before connecting screens.

Use canonical events lead.created, lead.assigned, lead.status_changed, lead.follow_up_due, lead.inactive, lead.converted and lead.duplicate_detected. Add score-threshold and SLA expiry events. Include event ID, workspace, lead, timestamp, actor, origin, version and relevant before/after values. Persist rule version and action results. Key effects by workspace/rule version/event/action. Bound recursion depth and repeated rule visits. Recheck eligibility when due. A paused or disabled rule suppresses pending effects; simulation reports what would match. Backoff, cap attempts, record permanent failure and allow restricted replay of unfinished effects.

| Starter rule | Trigger and result | Critical test |
|---|---|---|
| Website enquiry | Create → route or retain in queue, create first-response follow-up, notify owner. | Duplicate webhook creates one lead and one set of effects. |
| High priority | Score crosses threshold → update priority, notify team lead, create call task. | Recalculation within same band produces no second task. |
| No response | Business-hour SLA expires → recheck contact, escalate, log breach. | Qualifying contact just before deadline suppresses escalation. |
| Proposal due | Proposal and due date match → create or notify on configured follow-up. | Reschedule invalidates old scheduled occurrence. |
| Stale lead | Inactivity threshold → internal review and nurture/close suggestion. | No automatic external message; new activity cancels stale action. |
| Won | Authorized conversion or request → optional onboarding once. | Concurrent manual and automated conversion returns one Client. |
| Duplicate | Normalized match → review candidate. | Dismissal persists and no automatic destructive merge occurs. |

## 8. AI, acquisition and communications
- Research companies using approved sources or supplied context; present likely needs as inference. Enrich existing lead fields with per-field evidence, retrieval time, confidence, model/version and review. Preserve original suggestions and decisions. Missing/conflicting evidence and provider failures have distinct states.
- Deterministic score: fit 30, intent 25, engagement 20, readiness 15, completeness 10. Show components, missing information, version and bands 80–100, 60–79, 40–59, 0–39. Validate sum of weights, rounding and recomputation. AI may explain or propose calibration.
- Qualification copilot proposes status/questions; outreach drafts accept channel/service/tone; meeting summaries capture needs, objections and next actions; pipeline insights cite authorized aggregate metrics and period. Treat retrieved content as untrusted. Never guess contacts or harvest private accounts.
- Manual, website, referral/partner, event and approved ad campaign sources feed the same lead creation policy. CSV flow: size-limited upload, parse, map, validate, preview, duplicate scan, confirm, resumable row writes and report with row numbers/reasons. Recheck duplicates on commit; replay only unfinished rows.
- In-app assignment, due/overdue, stage and automation-failure alerts. Optional internal email digest and assignment notices. Customer email uses approved sender, reply ingestion and unsubscribe. WhatsApp uses approved integration/templates and opt-in. Persist consent by channel and source. Bind approval to recipient, channel and draft version; material edits invalidate approval. Recheck suppression at send time and deduplicate provider callbacks and delivery records.

## 9. Analytics and advanced features
Compute all p15 metrics from scoped events: period-created non-test leads; unique contacted/eligible leads; unique qualified/creation cohort; advancing/entering stage; uniquely converted/eligible cohort; median creation-to-first-contact plus SLA compliance; on-time completions/due tasks; qualified and converted by source/campaign; open estimated value grouped by currency; successful/eligible runs; accepted or edited/reviewed AI fields. Show counts, cohort observation window, sample sizes and unavailable denominators. Deduplicate reopenings within a cohort; keep historical source attribution. Report workspace funnel, owner workload, source quality, automation health and AI quality. Display spend only from reliable inputs. Audit and authorize exports.

| Advanced release | Usable increment and verification |
|---|---|
| Bulk operations | Preview selected records, authorize each item, execute resumably and report partial failures. |
| Custom pipelines | Version workspace stages with canonical reporting map; existing leads retain valid stage references. |
| Assignment | Atomic round-robin cursor and capacity-aware routing; simultaneous intake respects eligible owners and limits. |
| Multi-step sequences | Versioned enrollment and scheduled steps; stop on reply, opt-out, closure or cancellation as configured. |
| Fuzzy matching | Ranked company candidates, explain match signals, require reviewer decision. |
| Model-assisted calibration | Compare suggested weights against historical outcomes, review and version changes, allow rollback. |
| Scheduled research | Admin-approved scope, cadence, limits and review queue. |
| Sequence recommendations | Propose next steps/channel using consent and stage; user approves enrollment. |
| Landing-page builder | Admin edits, previews, publishes and disables a workspace form page; test lead attribution from published page. |
| Multi-touch attribution | Store ordered touchpoints, version attribution model, reconcile allocated credit to one conversion. |

## 10. Implementation sequence and release gates
| Slice | Deliverable | Evidence to exit |
|---|---|---|
| 0. Decisions | Confirm access/team model, Won policy, required Client fields, SLA calendar, sources, retention, providers and release flags. | Approved decisions; baseline build/lint and known failures recorded. |
| 1. Foundation | API/worker entry points, guards, scoped repositories, validation, OpenAPI, health, secrets and emulator setup. | Two workspaces isolated through API and direct Firestore rules. |
| 2. First vertical slice | Website/manual capture, queue, owner, list/detail, contact activity, follow-up, Won and Client conversion. | Run via actual React UI, open converted Client in legacy detail; concurrent conversion verified. |
| 3. Sales operations | All stage/qualification flows, pipeline, archive, duplicate decisions, imports, attribution, export, filters and saved views. | Interrupted import resumes without duplicates, negative role tests pass. |
| 4. Automation | Worker leases/outbox, seven starters, deterministic score, business hours, rule editor, simulations, retries and notifications. | Crash after first effect, replay, stale job and mutual rule loops verified. |
| 5. Research and outreach beta | Seven AI features, field review, provider adapters, versioned approval, consent, digest and callbacks. | Unknown evidence, cross-workspace denial and opt-out after approval verified using isolated fixtures. |
| 6. Reporting | Metric contracts, dashboards, scoped exports, audit and retention. | Fixture with reopening, no response, multiple currencies and zero denominator matches expected counts. |
| 7. Advanced capabilities | Ten increments in section 9, separately feature-flagged. | Per-row workflow passes including replay, permissions and historical compatibility. |
| 8. Release | Security/regression, responsive/keyboard UX, representative performance, builds, monitoring and recovery. | Verify all applicable Appendix B entries, rehearse worker recovery, backup restoration and rollback. |
The source roadmap totals 17.5–30 working days for its listed phases. It does not separately estimate all advanced increments, provider approvals or external deployment work. Re-estimate by slice after foundation and first vertical slice.

## 11. Verification and rollout
Existing baseline commands: npm run lint and npm run build. Proposed backend unit, Firestore/Auth emulator integration, worker recovery and browser E2E suites need scripts. Test missing/expired tokens, revoked membership, workspace switching, role exceptions and direct child-record reads; include imports, exports, reports, workers and AI retrieval. Exercise archive, normalized duplicates, merge, concurrent conversion, lost HTTP response, schedule changes, terminal failures, callbacks and consent races. Exercise all p16 regression flows including invitations, Clients, Contacts, Projects, Tasks, Invoices, HRM, attendance, dashboard, protected routes, responsive layouts, rules and indexes.

Deploy new indexes and server-side secrets to staging first. Enable API and worker for a test workspace, validate queue lag and errors, enable core pilot, then widen rollout. Activate AI and approved customer delivery separately. Roll back by disabling new entry points and worker dispatch, preserving committed history and inspecting pending external deliveries before replay. Document restore from backup in an isolated environment. Validate access, counts, converted links and outbox consistency before reopening writes.

## 12. Instructions for Claude Sonnet High Effort
Use this file as the implementation plan and its appendix as the source checklist. First inspect the working tree and reconcile any changed paths; preserve user edits. In planning mode return affected files, open product decisions and the first slice's acceptance tests. Wait for implementation authorization. Once authorized, deliver slices in order, map each source requirement to code and test evidence, and record external dependencies honestly. Keep existing modules working. Never mark mock-only UI, an unconfigured provider or an unexecuted test as verified.

## Appendix · Source requirements by PDF page
The following is the extracted text of the supplied specification. Retained for direct requirement tracing, including repeated requirements and the original naming differences. The source's implementation prompts are reference material for the future implementation phase.

### Source page 1

```text
POEAGE CRM


AI Lead Generation
& Lead Automation
Complete product requirements, workflows, AI capabilities, data model, NestJS APIs, security controls,
QA plan and implementation roadmap



 Document                 Product and Technical Specification

 Product                  Poeage CRM – Lead Automation Module

 Company                  Poeage Technology Private Limited

 Architecture             React + TypeScript + NestJS + Firebase Auth + Firestore

 Version                  1.0 | 26 November 2026

 Status                   Implementation blueprint; validate business rules before production




Core recommendation
Add a dedicated Leads and Automation module alongside the existing CRM. Preserve Clients, Projects, Tasks,
Invoices, Employees and other working modules while introducing lead automation incrementally.




CONFIDENTIAL – PRODUCT PLANNING DOCUMENT
```

### Source page 2

```text
Document guide
 This document is an engineering blueprint. It describes proposed capabilities and architecture; it does not claim these features
 are already implemented in the repository.

 1. Executive summary and product outcomes

 2. Existing Poeage CRM baseline and integration strategy

 3. Scope, roles and permissions

 4. Lead lifecycle and qualification

 5. Workflow automation engine

 6. AI lead generation and intelligence

 7. Screens and user experience

 8. Firestore data model and indexes

 9. NestJS backend architecture

 10. REST API specification

 11. Integrations and notifications

 12. Security, privacy and governance

 13. Analytics and KPIs

 14. Testing and acceptance criteria

 15. Implementation roadmap

 Appendix A. Copilot prompts

 Appendix B. Release checklist




POEAGE CRM | LEAD AUTOMATION                                                                                                 Page 2
```

### Source page 3

```text
1. Executive summary
 Poeage CRM should gain a dedicated Lead Automation module that captures prospects, organizes them, prioritizes
 opportunities, schedules follow-ups, automates routine actions and converts qualified leads into existing Client records.

 Four product pillars
  • Lead management: one workspace for manual leads, website enquiries, referrals, imports and approved integrations.

  • Workflow automation: rule-based assignment, reminders, task creation, notifications and stage-based actions.

  • AI assistance: source-backed research, structured summaries, explainable scoring, qualification questions and outreach drafts
    for human review.

  • Pipeline intelligence: dashboards for lead volume, source quality, conversion, response time, follow-up completion and
    estimated pipeline value.

 Recommended delivery strategy
 Do not migrate the entire CRM to NestJS before shipping lead automation. Build NestJS as a new backend service
 for the new Leads module. Keep existing CRM screens and Firebase services operational. Migrate older modules
 later, one at a time.

  Outcome                      Product capability

  Faster response              Assignment rules, response-time SLA and reminders.

  Better prioritization        Configurable lead score with visible score components.

  Less repetitive work         Reusable workflows, task creation and notifications.

  Cleaner customer data        Duplicate review and controlled lead-to-client conversion.

  Safer AI use                 Human approval for outbound messages; evidence and confidence for enrichment.




POEAGE CRM | LEAD AUTOMATION                                                                                                 Page 3
```

### Source page 4

```text
2. Existing Poeage CRM baseline
 The inspected repository uses React 18 + TypeScript + Vite, Tailwind CSS, React Router, Zustand, TanStack Query, Firebase
 Authentication and Cloud Firestore. Existing business modules use direct Firestore services. No NestJS backend was present
 in the inspected repository.

 Existing areas include authentication, dashboard, clients, contacts, projects, tasks, employees, HRM, payroll, attendance,
 billing, calendar, messaging, reports, certifications and an AI assistant.

 Integration requirements
  • Preserve existing Client records and Client type. Create a separate Lead entity rather than overloading Client with prospect
    workflow fields.

  • Keep Firebase Authentication for sign-in. Frontend obtains a Firebase ID token and sends it to NestJS as a Bearer token.

  • Use Firebase Admin SDK only on the server. Admin SDK bypasses Firestore Security Rules, so backend code must enforce
    workspace and role access explicitly.

  • Never trust workspaceId sent by the browser. Resolve workspace membership from verified identity and server-side records.

  • Keep existing Clients page and Firestore service working while Leads is introduced.

  • Move AI provider credentials to NestJS. Never expose AI keys in Vite frontend bundles.

 Target architecture
 React application → NestJS REST API → Firebase Admin SDK → Cloud Firestore. Firebase Authentication remains
 the identity provider. NestJS validates identity, workspace membership, permissions, business rules and AI
 requests.

 Deployment layout
 Frontend: current Vite application and hosting. Backend: separate NestJS service, for example api.poeagecrm.in. Data:
 existing Firebase project. Secrets: server environment or managed secret store; never committed to Git.




POEAGE CRM | LEAD AUTOMATION                                                                                                   Page 4
```

### Source page 5

```text
3. Scope, roles and permissions
  Capability                          MVP                                            Later release

  Lead CRUD and archive               Yes                                            Bulk operations

  Pipeline stages and filters         Yes                                            Custom pipelines

  Assignment                          Manual + basic rules                           Round-robin / capacity-aware

  Follow-up tasks                     Yes                                            Multi-step sequences

  Duplicate detection                 Email / phone match                            Fuzzy company matching

  Lead scoring                        Rule-based                                     Model-assisted calibration

  AI research                         User-triggered, source-backed                  Approved scheduled research

  AI drafts                           Human approval                                 Sequence recommendations

  Website form                        Yes                                            Landing page builder

  Attribution                         Source / campaign                              Multi-touch attribution


 Roles
  Role                           Recommended permissions

  super_admin                    Platform support under an approved support policy.

  admin                          Workspace settings, imports, assignment, automations and reports.

  project_manager                Manage permitted leads and convert when authorized.

  team_lead                      Team visibility, assignment and coaching reports.

  sales_user (recommended)       Own leads, log activity, complete follow-ups and request conversion.

  developer / HR / finance       No default sales-lead access; grant only explicit least-privilege permissions.


 The inspected role list did not include sales_user. Add a dedicated sales role only after updating frontend types, backend
 authorization, UI permission checks and relevant Firestore rules.




POEAGE CRM | LEAD AUTOMATION                                                                                                  Page 5
```

### Source page 6

```text
4. Lead lifecycle and qualification
  Stage                 Meaning                                                Typical next action

  New                   Captured, not reviewed                                 Validate and assign

  Contacted             First contact attempt logged                           Record outcome and next step

  Qualified             Need and fit understood                                Discovery or proposal

  Proposal              Offer shared                                           Set decision date and follow-up

  Negotiation           Commercial discussion active                           Record objections and commitment

  Won                   Agreed to proceed                                      Convert to Client and onboard

  Lost                  Closed without conversion                              Record loss reason

  Nurture               Not ready now                                          Relevant, permitted follow-up


 Lifecycle rules
  • Every stage change records previous stage, new stage, actor, timestamp and optional reason.

  • Every open lead has an owner or appears in an unassigned queue.

  • Every active lead should have a next action or a reason why no follow-up is scheduled.

  • Won conversion is idempotent: retries must not create duplicate Client records.

  • Lost leads require a reason: no response, budget, timing, competitor, not a fit or invalid enquiry.

  • Reopening a lost lead preserves the earlier loss event in its activity history.

 Qualification checklist
  • Need: What business problem or outcome is required?

  • Fit: Does the prospect match Poeage's supported services and target profile?

  • Authority: Is the contact a decision-maker or a route to one?

  • Budget: Is there a known budget or procurement path? Never invent one.

  • Timing: Is there a target decision or implementation date?

  • Next step: Is a meeting, demo, proposal or follow-up agreed?




POEAGE CRM | LEAD AUTOMATION                                                                                      Page 6
```

### Source page 7

```text
5. Workflow automation engine
 Use a controlled rule engine. Each rule has a trigger, optional conditions, actions, execution limits and an audit trail. Start with
 event-driven rules; add scheduled jobs after reliability and tenant isolation are tested.

  Element                 Purpose                                         Example

  Trigger                 Event starts a rule                             lead.created

  Conditions              Filters that must match                         source=website; industry=manufacturing

  Actions                 Operations to perform                           assign owner; create task; notify

  Schedule                Delay or due time                               remind after 2 business hours

  Guardrails              Prevent loops and repeats                       one run per lead/event

  Audit                   Record outcome                                  success / skipped / failed / retrying


 Recommended triggers
  • lead.created

  • lead.assigned

  • lead.status_changed

  • lead.follow_up_due

  • lead.inactive

  • lead.converted

  • lead.duplicate_detected

 Starter automations
  Automation                  Trigger / condition                          Action

  New web enquiry             lead.created; source=website                 Assign owner; create first-response task; notify owner.

  High-priority lead          Score >= configured threshold                Set priority; notify team lead; create call task.

  No first response           No contact activity within SLA               Notify owner; escalate; record SLA breach.

  Proposal follow-up          Stage=proposal; due date reached             Create task and notify owner.

  Stale lead                  No activity for configured period            Create review task; suggest nurture/close; do not
                                                                           auto-message.

  Won lead                    Stage changes to won                         Run conversion; create onboarding task if configured.

  Possible duplicate          Email/phone match                            Flag for review; never silently merge.


 Execution requirements
  • Persist each run with workspaceId, ruleId, leadId, idempotency key, status, attempts and timestamps.

  • Use a queue/worker for delayed actions; do not hold an HTTP request open for a scheduled task.

  • Use bounded retries with backoff and a dead-letter state for persistent failures.

  • Prevent recursive loops using originating automationRunId and repeat limits.

  • Version rules so historical runs remain explainable; support pause, disable and test-run.




POEAGE CRM | LEAD AUTOMATION                                                                                                         Page 7
```

### Source page 8

```text
6. AI lead generation and intelligence
 AI should accelerate research and prioritization while preserving accuracy and human control. AI output is a suggestion, not
 verified truth.

  Feature                   Input                                              Output / control

  Company research          Company name, website or user context              Summary, sector, likely needs and source links; user reviews.

  Profile enrichment        Existing lead + approved public sources            Suggested fields with source, retrieval time and confidence.

  Lead scoring              Profile, activity and configured rules             Score, components, rationale and missing information.

  Qualification copilot     Notes and user-entered answers                     Suggested status and discovery questions.

  Outreach draft            Profile, service, channel and tone                 Editable draft; human approval before sending.

  Meeting summary           User-provided notes/transcript                     Needs, objections, actions and proposed next step.

  Pipeline insight          Authorized aggregate CRM metrics                   Patterns and questions tied to underlying metrics.


 Example configurable 0–100 score
  Dimension                     Weight                  Signals

  Customer fit                  30                      Industry, company profile, service and region fit.

  Intent                        25                      Explicit enquiry, demo request, quote request.

  Engagement                    20                      Replies, meetings, form completion and interactions.

  Readiness                     15                      Decision process, timing, budget clarity and authority.

  Data completeness             10                      Valid company, contact method, role and context.


 Illustrative score bands: 80–100 Priority; 60–79 Promising; 40–59 Developing; 0–39 Incomplete / unqualified. Tune weights
 against actual conversion outcomes; score is not a promise of conversion.

 AI safety controls
  • Use approved APIs and public sources only; respect source terms, privacy rules and applicable laws.

  • Do not bypass access controls, scrape private accounts, harvest personal contact data or guess email/phone details.

  • Store source URL, retrieval timestamp, field provenance and confidence for enriched facts.

  • Never invent company facts, contacts, revenue or employee count. Return 'not found' when evidence is missing.

  • Require human approval for outbound messages and campaign enrollment; support opt-out and suppression.

  • Keep provider keys server-side and retrieve only tenant-authorized CRM context.




POEAGE CRM | LEAD AUTOMATION                                                                                                                   Page 8
```

### Source page 9

```text
7. Screens and user experience
  Screen                         Core components

  Lead dashboard                 New leads, overdue follow-ups, unassigned queue, funnel, source and owner workload.

  Lead list                      Search, filters, saved views, assignment, permission-controlled export and pagination.

  Lead detail                    Company/contact profile, stage, score breakdown, owner, notes, next follow-up and activity.

  Create/edit                    Validated fields, source, communication preference, assignment and duplicate warning.

  Pipeline board                 Stage columns and cards; stage transitions permission-checked.

  Automation center              Rule list/builder, test-run, history, pause/enable and errors.

  AI research panel              Source-backed research with field-level accept/reject.

  Settings                       Stages, score weights, SLA, sources, assignment and notification preferences.


 Lead detail layout
  • Header: company, contact, stage, priority, score and owner.

  • Next action: due date, task type, owner and completion control.

  • Tabs: Overview, Activity, Follow-ups, AI Research and Related Client after conversion.

  • Timeline: creation, assignment, calls, emails, meetings, notes, stage changes, automation and conversion.

  • Actions: edit, assign, note, schedule follow-up, draft outreach, mark lost and convert.

 UX quality requirements
  • Show loading, empty, error, permission-denied and offline states.

  • Do not show AI-generated fields as verified until accepted by a user.

  • Use server-side pagination and filtering; support keyboard navigation and accessible labels.

  • Confirm destructive actions, merges and conversions.




POEAGE CRM | LEAD AUTOMATION                                                                                                   Page 9
```

### Source page 10

```text
8. Firestore data model and indexes
 Add a dedicated leads collection. Do not destructively alter existing Client documents. Store timestamps as Firestore
 Timestamp values in the backend and serialize to ISO strings in API responses.

  Field                               Type                            Purpose

  workspaceId                         string                          Tenant boundary; set and verify server-side.

  name / company                      string                          Contact and company names.

  email / phone                       optional string                 Normalized contact channels.

  website / industry                  optional string                 Company profile.

  source / sourceDetail               string                          Manual, website, referral, event, import, partner.

  campaignId                          optional string                 Campaign attribution.

  status                              enum                            new, contacted, qualified, proposal, negotiation, won, lost, nurture.

  priority / score                    enum / number                   low-medium-high; score 0–100.

  scoreVersion                        string                          Version of scoring rules.

  estimatedValue / currency           optional number/string          Commercial estimate, clearly labelled.

  assignedTo                          optional string                 Owner user ID.

  nextFollowUpAt / lastContactedAt    optional timestamp              Operational dates.

  consentStatus / preferredChannel    optional enum                   Communication preference and permission.

  notes                               optional string                 User-entered context.

  convertedClientId                   optional string                 Existing Client record ID.

  createdBy / createdAt / updatedAt   string / timestamp              Audit metadata.


 Supporting collections
  Collection                          Purpose

  leadActivities                      Append-only events: workspaceId, leadId, type, actor, summary, timestamp.

  leadFollowUps                       Tasks: leadId, owner, dueAt, type, status, outcome and completion time.

  leadAutomationRules                 Workspace rule definitions, conditions, actions, enabled flag and version.

  leadAutomationRuns                  Rule execution, idempotency key, status, attempts, result and timestamps.

  leadSources                         Workspace-configured source labels and attribution.

  leadResearch                        AI research, source URLs, confidence, model/version and reviewer.

  leadSuppression                     Opt-out/suppression records and reason; minimize stored personal data.


 Indexes and duplicate handling
 Plan composite indexes for workspaceId + status + updatedAt; workspaceId + assignedTo + status; workspaceId +
 nextFollowUpAt + status; workspaceId + source + createdAt; and workspaceId + score. Start duplicate matching with
 normalized email and phone. Show possible matches for human review; preserve history and references during any merge.




POEAGE CRM | LEAD AUTOMATION                                                                                                                  Page 10
```

### Source page 11

```text
9. NestJS backend architecture
 Use NestJS with the Express platform adapter. Separate modules by domain and validate every request using DTOs.
          backend/ src/ main.ts / app.module.ts common/ guards, decorators, filters, interceptors config/ firebase/
          Firebase Admin module and service auth/ token and user context workspace/ membership resolution leads/
          controller, service, repository, DTOs lead-activities/ lead-followups/ lead-automation/ rules, engine, workers
          ai/ provider abstraction, prompts, service notifications/ health/ test/ .env.example package.json


 Core responsibilities
  • FirebaseAuthGuard: verify Firebase ID token and attach verified UID/claims.

  • WorkspaceGuard: resolve active workspace membership from trusted records.

  • RolesGuard: enforce role/action permissions on every protected operation.

  • LeadsService: apply business rules and tenant-scoped repository operations.

  • AutomationEngine: evaluate events, enqueue actions and record execution outcomes.

  • AIService: retrieve authorized context, call provider, validate output and attach provenance.

  • Audit layer: record sensitive changes, exports, merges, conversions, rule edits and AI acceptance.

 Backend hardening
  • Global ValidationPipe: whitelist, transform and forbidNonWhitelisted.

  • Exact-origin CORS, Helmet, request size limits, rate limiting and redacted structured logs.

  • Keep service-account credentials in managed secrets or secure environment configuration; exclude key files from Git.

  • Use transaction/idempotency for conversion and retryable automation actions.

  • Never expose raw Admin SDK errors, provider secrets or stack traces.




POEAGE CRM | LEAD AUTOMATION                                                                                               Page 11
```

### Source page 12

```text
10. REST API specification
 Base path: /api/v1. Protected requests require Authorization: Bearer . Workspace context is resolved by the
 backend; the browser must not choose arbitrary workspace IDs.

  Method / endpoint                                   Purpose

  GET /auth/me                                        Verified user and active workspace context.

  GET /leads                                          Paginated list with search, stage, owner, source and due filters.

  POST /leads                                         Create lead; validate fields and duplicate candidates.

  GET /leads/:id                                      Read one authorized lead.

  PATCH /leads/:id                                    Update fields and record activity.

  POST /leads/:id/assign                              Assign or reassign owner.

  POST /leads/:id/status                              Change stage with transition validation.

  POST /leads/:id/activities                          Add call, meeting, email, note or activity.

  GET /leads/:id/activities                           Paginated activity timeline.

  POST /leads/:id/follow-ups                          Create follow-up task.

  PATCH /follow-ups/:id                               Reschedule, complete or cancel.

  POST /leads/:id/convert                             Idempotent conversion to existing Client.

  POST /leads/:id/ai/research                         Source-backed company research.

  POST /leads/:id/ai/draft                            Generate editable outreach draft.

  GET /lead-dashboard/summary                         Workspace-authorized pipeline and activity metrics.

  GET/POST /automations/rules                         List or create rules; admin permission for creation.

  PATCH /automations/rules/:id                        Update, pause or enable rule.

  GET /automations/runs                               Paginated execution history.


 Example create-lead payload
            { "name": "Contact name", "company": "Example Manufacturing", "email": "contact@example.com", "phone":
            "+91XXXXXXXXXX", "industry": "Manufacturing", "source": "website", "status": "new", "priority": "medium",
            "notes": "Requested a CRM demo" }


 API conventions
  • Use stable error codes: VALIDATION_ERROR, UNAUTHENTICATED, FORBIDDEN, NOT_FOUND,
    DUPLICATE_REVIEW_REQUIRED, RATE_LIMITED.

  • Use cursor pagination; include next cursor and page size.

  • Use idempotency keys for conversion, imports and retryable actions.

  • Document endpoints with Swagger/OpenAPI; keep DTOs aligned with frontend TypeScript types.




POEAGE CRM | LEAD AUTOMATION                                                                                              Page 12
```

### Source page 13

```text
11. Integrations and notifications
  Channel                  Integration approach                                  Controls

  Website form             Public NestJS endpoint or signed webhook.             Rate limit, abuse checks, consent capture.

  Manual entry             Authenticated CRM form.                               Role check, duplicate warning, audit.

  CSV import               Upload, map, validate, preview, confirm and batch     File limits, row errors, duplicate review.
                           write.

  Referral / partner       Partner form or controlled import.                    Attribution and permission/notice.

  Ad campaigns             Official platform API or approved import.             Follow platform terms; store campaign IDs.

  Email                    Provider adapter for approved messages and replies.   Verified sender, unsubscribe, suppression.

  WhatsApp                 Official Business Platform or approved provider.      Opt-in, approved templates and opt-out.


 Import workflow
  • Upload → parse → map columns → validate → preview → duplicate scan → user confirmation → batch write → import report.

  • Report accepted, rejected, duplicate candidates and skipped rows with row numbers and reasons.

  • Use import job IDs to resume safely after transient failures.

  • Do not guess missing contact data or enrich records without an approved, user-requested process.

 Notification types
  • In-app: assignment, due follow-up, overdue task, stage change and automation failure.

  • Email: optional daily digest, assignment notice and approved customer communications.

  • WhatsApp: only through an approved business integration with valid permission and policy-compliant templates.

  • Use event IDs and delivery records to prevent duplicate notifications.




POEAGE CRM | LEAD AUTOMATION                                                                                                  Page 13
```

### Source page 14

```text
12. Security, privacy and governance
  Control                    Requirement

  Authentication             Verify Firebase ID token on every protected request.

  Tenant isolation           Resolve membership server-side; workspace-scope every query/write; verify record ownership.

  Authorization              Enforce least-privilege permissions in backend routes and service methods.

  Secrets                    Store Firebase and AI credentials server-side; rotate if exposed.

  Data minimization          Collect only fields needed for legitimate sales operations.

  Communication consent      Track channel permission/preference and source where applicable; honor opt-outs.

  Audit trail                Record assignment, stage, merge, conversion, export, rule edits and AI acceptance.

  Retention                  Define retention/deletion rules for stale leads, imports, activity and research.

  Rate limiting              Protect public forms, AI endpoints, imports and messaging callbacks.

  Logging                    Redact tokens, secrets and unnecessary contact details; use request IDs.


 Critical Firestore Admin SDK note
 Firebase Admin SDK bypasses Firestore Security Rules. NestJS is therefore a privileged data access layer. Every
 read and write must apply explicit workspace filters and permission checks. A route guard alone is insufficient if a
 service method can be called without tenant-scoped filters.

 Privacy review
 Before production prospecting, review applicable Indian privacy and communications requirements, source terms,
 messaging-provider policies and customer consent language. This document is engineering guidance, not legal advice.




POEAGE CRM | LEAD AUTOMATION                                                                                               Page 14
```

### Source page 15

```text
13. Analytics and KPIs
  Metric                           Definition

  New leads                        Leads created in selected period, excluding test records.

  Contact rate                     Leads with genuine contact activity / eligible new leads.

  Qualification rate               Leads entering qualified / leads created in cohort.

  Stage conversion                 Leads advancing to next stage / leads entering source stage.

  Lead-to-client conversion        Unique leads converted to Clients / eligible leads in cohort.

  First-response time              Creation to first recorded contact; report median and SLA compliance.

  Follow-up completion             Follow-ups completed on time / follow-ups due.

  Source quality                   Qualified and converted leads grouped by source/campaign.

  Pipeline value                   Sum of estimated values for open opportunities; label as estimate.

  Automation success               Successful runs / eligible automation runs.

  AI acceptance                    Suggestions accepted or edited / reviewed; not factual accuracy by itself.


 Dashboard views
  • Workspace overview: funnel, new leads, overdue follow-ups, unassigned leads and source mix.

  • Sales owner: personal pipeline, due today, overdue, response-time performance and workload.

  • Source performance: volume, qualification and conversion rates; include campaign cost only if reliable spend data exists.

  • Automation health: executions, failures, retries, disabled rules and processing delay.

  • AI quality: accepted, edited, rejected and user-reported inaccurate suggestions.

 Reporting rules
  • Use cohort-based conversion and explain mismatched date windows.

  • Show counts alongside percentages and indicate sample sizes.

  • Do not label estimated opportunity value as booked revenue.

  • Permission-check and audit all exports.




POEAGE CRM | LEAD AUTOMATION                                                                                                    Page 15
```

### Source page 16

```text
14. Testing and acceptance criteria
  Area                         Acceptance criteria

  Authentication               Missing, invalid and expired tokens are rejected.

  Tenant isolation             Workspace A cannot list/read/update/delete/export/convert workspace B leads.

  Role permissions             Unauthorized roles cannot configure rules or perform restricted exports.

  Lead CRUD                    Valid records save; invalid fields and stage values are rejected.

  Duplicates                   Candidates are shown; no silent merge.

  Conversion                   One lead creates one Client; retry returns existing conversion.

  Automation                   One run per idempotency key; retry and failure states visible.

  Follow-ups                   Due and overdue filtering uses workspace timezone settings.

  AI research                  Sources and confidence shown; unsupported fields marked unknown.

  AI messaging                 Human approval required; opted-out contacts suppressed.

  Performance                  Paginated endpoints tested with representative workspace data.

  Regression                   Existing Clients, Projects, Tasks, Invoices, HRM and auth flows still work.


 Regression checklist
  • Sign-in, sign-out, verification and invitation acceptance.

  • Workspace setup, membership and role display.

  • Clients list/detail, contacts and project relationships.

  • Projects, tasks, invoices, attendance and dashboard.

  • Firestore rules/indexes, route protection and responsive layout.

  • Production frontend build, backend build, unit tests and end-to-end smoke tests.




POEAGE CRM | LEAD AUTOMATION                                                                                  Page 16
```

### Source page 17

```text
15. Implementation roadmap
 The ranges below are planning estimates for a developer familiar with the repository. Actual effort depends on selected AI and
 messaging providers, UI finish, test coverage and deployment setup.

  Phase                   Deliverables                                                                          Estimate

  0. Decisions            Confirm stages, roles, fields, sources, score, SLA and notifications.                 0.5–1 day

  1. Backend foundation   NestJS, config, Firebase Admin, auth/workspace/role guards, health, Swagger, tests.   2–3 days

  2. Lead core            Lead CRUD, activity, follow-ups, duplicate detection and indexes.                     3–5 days

  3. Frontend             Navigation, list, create/edit, detail, timeline, pipeline and API client.             3–5 days

  4. Automation MVP       Triggers, task creation, notifications, run logs, retries and admin UI.               3–5 days

  5. AI assistance        Research, score explanation and outreach draft with approval.                         2–4 days

  6. Conversion +         Idempotent Client conversion, funnel and reporting.                                   2–3 days
  analytics

  7. QA + deployment      Security, regression, secrets, monitoring and release readiness.                      2–4 days


 MVP release boundary
 Release when lead CRUD, assignment, pipeline, activity, follow-ups, basic automation, duplicate review, conversion,
 workspace security and regression tests are complete. Release AI research and AI drafting as a controlled beta after
 core operations are stable.

 Key risks and mitigations
  • Scope expansion: defer full CRM migration, advanced attribution and autonomous campaigns.

  • Tenant leakage: server-side workspace scoping and negative cross-tenant tests.

  • Unreliable jobs: persisted queue, idempotency, retries and run history.

  • AI hallucinations: source provenance, unknown values and human review.

  • Messaging compliance: approved providers, permission and suppression.

  • Legacy regression: add the module alongside existing services and migrate gradually.




POEAGE CRM | LEAD AUTOMATION                                                                                                Page 17
```

### Source page 18

```text
Appendix A. Copilot implementation prompts
 Run one prompt at a time in Copilot Agent mode. Ask it to inspect first, make scoped changes, run tests and report exact
 changed files. Commit after each verified phase.

 Prompt 1 – NestJS foundation
          Inspect the existing Poeage CRM repository before editing. Create a separate backend/ NestJS application using
          the Express adapter. Add config validation, Firebase Admin initialization, Firebase ID token guard, server-side
          workspace membership guard, role authorization guard, /api/v1 prefix, exact-origin CORS, Helmet, global DTO
          validation, health endpoint, Swagger and unit tests. Do not modify existing React features or Firestore data.
          Never commit service-account JSON or secrets. Do not trust workspaceId from request bodies. Build and test;
          report changed files and remaining setup steps.


 Prompt 2 – Lead data and APIs
          Implement a dedicated leads domain in NestJS. Add DTOs, repository and service for
          create/list/get/update/assign/status change. Enforce workspace scoping and role permissions in every service
          method. Add leadActivities and leadFollowUps, pagination, duplicate candidate detection and cross-workspace
          denial tests. Do not change the existing Client schema. Document Firestore indexes and sample API requests.


 Prompt 3 – React Leads module
          Add a Leads feature to the existing React 18 + TypeScript + Vite app. Preserve all current CRM routes and
          services. Create a typed API client that attaches the current Firebase ID token. Build Leads list, filters,
          create/edit, detail timeline, follow-up panel and pipeline view. Add navigation and protected routes using
          existing conventions. Include loading, empty, error and permission states. Do not rewrite the existing Clients
          page.


 Prompt 4 – Automation MVP
          Implement a persisted lead automation engine in NestJS. Support lead.created, lead.assigned, lead.status_changed
          and lead_follow_up_due. Support task creation, assignment and in-app notification actions. Add idempotency,
          bounded retries, execution logs, pause/disable, admin permissions and tests for duplicate event delivery and
          loops. Do not send external email or WhatsApp automatically.


 Prompt 5 – AI assistant
          Implement backend-only AI assistance for source-backed lead research, qualification questions, explainable score
          suggestions and outreach drafts. Use provider abstraction and server-side secrets. Use user-provided context or
          approved public sources only. Attach source URL, retrieval time and confidence. Return unknown when unverified.
          Require user review before saving AI fields or sending messages. Add prompt-injection handling, tenant-scoped
          retrieval, rate limits and tests. Remove browser-side provider secret usage without breaking the UI.


 Prompt 6 – Conversion and release QA
          Implement idempotent lead-to-existing-Client conversion using a Firestore transaction or equivalent safe
          pattern. Record convertedClientId and conversion activity. Add pipeline summary endpoints. Run backend tests,
          frontend build, lint and regression smoke tests for Clients, Projects, Tasks, Invoices, HRM and authentication.
          Add deployment docs, environment examples and release checklist. Do not claim tests passed unless commands ran
          successfully.




POEAGE CRM | LEAD AUTOMATION                                                                                                Page 18
```

### Source page 19

```text
Appendix B. Release checklist
 The module is ready for production only when all applicable items are verified:

 ■ Existing CRM functionality remains intact; no destructive Client migration occurred.

 ■ Backend verifies Firebase ID tokens and workspace membership.

 ■ Every lead query and mutation is workspace-scoped and permission-checked.

 ■ Lead, activity, follow-up, automation rule and run schemas are documented.

 ■ Lead create/edit, assignment, pipeline changes and activity logging work.

 ■ Follow-ups support due, overdue, completion and rescheduling.

 ■ Duplicate candidates are reviewable; no automatic destructive merge.

 ■ Lead-to-client conversion is idempotent and links to existing Client.

 ■ Automation runs are observable, retry-safe and protected against loops.

 ■ AI output includes provenance or is clearly marked as generated suggestion.

 ■ Outbound messages require human approval and respect consent/suppression.

 ■ Secrets are not committed or exposed in frontend bundles.

 ■ Cross-workspace negative tests pass.

 ■ Frontend/backend builds, unit tests and regression smoke tests pass.

 ■ Monitoring, backup/restore and rollback steps are documented.

 ■ Workspace admins can configure stages, scoring and automations.

 Final recommendation
 Build Lead Automation as an additive capability: NestJS for new lead and AI workflows, Firebase Authentication for
 identity, Firestore for persistence and the current React CRM for the user experience. Ship reliable lead capture,
 ownership, follow-ups and conversion first; add AI research and advanced automation after security, data quality
 and auditability are proven.


 End of specification | Poeage Technology Private Limited | Version 1.0




POEAGE CRM | LEAD AUTOMATION                                                                                   Page 19
```

