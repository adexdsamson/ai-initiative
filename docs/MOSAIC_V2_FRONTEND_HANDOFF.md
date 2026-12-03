# Mosaic v2 — Frontend implementation handoff

**Audience:** Frontend agent / UI implementers  
**Scope:** Backend APIs and modules delivered through Phases 0–5 (foundations → admin config).  
**Deferred:** Phase 6 analytics charts/APIs — build after the case UI is stable.  
**Cutover:** Sharp upgrade; do **not** design the new UI around v1 `Project` fields or screens. Prefer `/cases*` over `/projects*`.

Related docs:

- Security notes: [`backend/docs/MOSAIC_V2_BACKEND_SECURITY.md`](../backend/docs/MOSAIC_V2_BACKEND_SECURITY.md)
- Stakeholder prototype (logic reference only): `frontend/src/demo/` at route `/v2-preview`

---

## 1. Auth and tenancy (every call)

| Requirement | Detail |
|-------------|--------|
| Auth | JWT cookie (or Bearer). Use existing session flow. |
| Org context | Header `X-Organization-Id` on all org-scoped routes. |
| Base path | `/api` |

On login / org select, read the user’s **role keys** and **capabilities** from session / membership (same pattern as today). Route the post-login home by **role segment** (below), not by a single shared dashboard.

---

## 2. Role segments and home views

Seeded v2 roles fall into four UI segments. A user may hold multiple roles; prefer the **most specific** home (CIO > Gate evaluator > Requester), or offer a segment switcher if product wants that.

### 2.1 Requester

| | |
|--|--|
| Role key | `Requester` |
| Capabilities | `cases.submit`, `cases.view.own` (also `projects.submit` during cutover) |
| Home | **My requests** — drafts + submitted cases **owned by this user only** |
| Primary actions | New intake, edit draft, submit, track status, complete **REWORK** tasks, download decision PDF when decided |

**Own-cases rule (mandatory):**

- `GET /cases` for a Requester (no `cases.view`) is **server-filtered** to `requester === current user`.
- Never show an org-wide case list, portfolio, or other people’s drafts to a Requester-only user.
- Case detail (`GET /cases/:id`) must 403 if not owner (unless admin / `cases.view`). Treat that as the source of truth; still do not link into foreign cases in the UI.

### 2.2 Gate roles (shared “work queue” shell)

Gate 1 and Gate 2 evaluators share the same **task-first** shell. Differences are which task types appear and what the complete/send-back forms require.

| Segment | Role keys | Typical task types |
|---------|-----------|-------------------|
| Solution clearance | `SolutionClearance` | `SOLUTION_CLEARANCE` |
| Gate 1 | `RegulatoryValidator`, `RiskValidator`, `StrategyValidator` | `GATE1_REGULATORY`, `GATE1_RISK`, `GATE1_STRATEGY` |
| Gate 2 assessment | `BpoEvaluator`, `EffortEvaluator` | `BPO_ASSESSMENT`, `EFFORT_ASSESSMENT` |
| Gate 2 validation | `FinancialValidator`, `ValueValidator`, `EffortValidator` | `FINANCIAL_VALIDATION`, `VALUE_VALIDATION`, `EFFORT_VALIDATION` |

| | |
|--|--|
| Capabilities | Task-specific `cases.task.*` + `cases.view` |
| Home | **Work queue** — open tasks for my roles (`GET /cases/work-queue` or `/cases/tasks/mine`) |
| Similar UI | List by SLA (`ok` / `due` / `overdue`), open case + task panel, complete / send-back / resolve-rework |
| Do not | Build four unrelated apps; reuse one queue + one case chrome, swap task forms by `task.type` |

Capability → task hint:

| Capability | Task type(s) |
|------------|----------------|
| `cases.task.solution_clearance` | `SOLUTION_CLEARANCE` |
| `cases.task.gate1.regulatory` | `GATE1_REGULATORY` |
| `cases.task.gate1.risk` | `GATE1_RISK` |
| `cases.task.gate1.strategy` | `GATE1_STRATEGY` |
| `cases.task.bpo` | `BPO_ASSESSMENT` |
| `cases.task.effort` | `EFFORT_ASSESSMENT` |
| `cases.task.financial` | `FINANCIAL_VALIDATION` |
| `cases.task.value` | `VALUE_VALIDATION` |
| `cases.task.effort_validation` | `EFFORT_VALIDATION` |

### 2.3 CIO

| | |
|--|--|
| Role key | `Cio` |
| Capabilities | `cases.decide`, `cases.view`, `dashboard.review` |
| Home | **CIO review** — cases in `CIO Review` + open `CIO_DECISION` tasks; **portfolio** of approved ranks |
| Specialized | Approve / reject / single-dimension rework; ranked portfolio; decision PDF |

### 2.4 Admin

| | |
|--|--|
| Access | Org `isAdmin` (and/or Admin capability checks on routes) |
| Home | Admin config (reference data, task templates + routing preview, form defs, rubrics, calendar, Gate 1 config, notification templates, retention) |
| Also | Task reassignment for stuck owners |

---

## 3. Case lifecycle (UI states)

```
Draft → Solution Clearance → Gate 1 Validation → Gate 2 Assessment
  → Gate 2 Validation → CIO Review → Approved | Rejected
```

Rework returns the case toward Gate 1 / Gate 2 / intake as needed; REWORK tasks appear for the section owner (often Requester or an evaluator).

Bands (after scoring / approve): `R1`, `R2`, `P1`–`P4`. Rank (`globalRank`) only on **Approved**.

---

## 4. Mosaic v2 API catalogue

All paths below are under `/api`. Auth + `X-Organization-Id` unless noted.

### 4.1 Cases — intake and list

| Method | Path | Capability / notes |
|--------|------|--------------------|
| `POST` | `/cases/drafts` | `cases.submit` or `projects.submit` — create/update draft body |
| `PATCH` | `/cases/drafts/:id` | Same; owner-only draft |
| `DELETE` | `/cases/drafts/:id` | Same; owner-only |
| `POST` | `/cases` | Submit (rate-limited). Runs deterministic rules + validation. |
| `GET` | `/cases` | List. **Requester without `cases.view` → own cases only.** `?mine=1` / `?scope=own` always forces owner-only (used by My requests). With `cases.view`, results are limited to own cases plus departments where that capability is held. Query: `?status=` |
| `GET` | `/cases/:id` | Detail + tasks + form definition snapshot. Id = Mongo id or `MOS-YYYY-#####` |
| `GET` | `/cases/:id/decision-record` | PDF; only if `Approved` or `Rejected` |
| `GET` | `/cases/portfolio` | Ranked approved list. Needs `cases.view` \| `cases.decide` \| `dashboard.review` |

**Submit / draft body (system fields + formData):**

- System: `title`, `groupDivision`, `projectType`, `platform`, `digitalProduct`, `swrReference`, `financialBasis`, `estimatedAnnualValueNgn`, `gate1: { r1a, r1b, r2 }` (`Yes`/`No`), `attachments[]`, `department`
- Descriptive: `formData` keyed by FormDefinition `fieldId`s (or top-level aliases for those ids)
- Load shape from `GET /form-definitions/active` and options from `GET /reference-data`

### 4.2 Tasks — queue and actions

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/cases/tasks/mine` | Open tasks for my roles / assignee. Query: `?sla=ok\|due\|overdue&type=` |
| `GET` | `/cases/work-queue` | Same filters + `{ tasks, summary }`. Default = actionable tasks for the caller’s roles. Admins see all open tasks. Decision roles may pass `?scope=org` for the org-wide queue. `cases.view` alone does **not** broaden the queue. |
| `POST` | `/cases/tasks/:taskId/complete` | See payloads below |
| `POST` | `/cases/tasks/:taskId/send-back` | `{ scopedSection, reason }` |
| `POST` | `/cases/tasks/:taskId/resolve-rework` | Patch fields / scores + `reason` |
| `POST` | `/cases/tasks/:taskId/reassign` | Admin: `{ assigneeUserId, reason, resetSla? }` |

**Complete payloads by task type:**

| Task type | Body |
|-----------|------|
| Most Gate 1 / clearance / validators | `{ outcome: "Approved", reason? }` |
| `BPO_ASSESSMENT` | `{ outcome: "Approved", reason` (narrative)`, estimatedAnnualValueNgn?, financialBasis? }` |
| `EFFORT_ASSESSMENT` | `{ outcome: "Approved", effortScores: { estimatedEffort, deliveryComplexity } }` (0–5) |
| `VALUE_VALIDATION` | `{ outcome: "Approved", valueScores?, reason? }` — **reason required if scores change** |
| `CIO_DECISION` | `{ decision: "approve"\|"reject"\|"rework", reason, scopedSection? }` — `scopedSection` required for rework and must be a `scores.*` path |

**Send-back `scopedSection` examples:** `intake.justification`, `gate1.r1a`, `scores.financial`, `scores.effort.estimatedEffort`, `scores.value.customerImpact`, …

SoD: actors cannot complete evaluation tasks on cases they requested (HTTP 403).

### 4.3 Forms, rubrics, reference, Gate 1 labels

| Method | Path | Who |
|--------|------|-----|
| `GET` | `/form-definitions/active` | Intake UI |
| `GET` | `/form-definitions` | Admin history |
| `GET` | `/form-definitions/:version` | Historical case render |
| `POST` | `/form-definitions/publish` | Admin — `{ name?, fields[], documentCategories[], changeNote }` |
| `GET` | `/rubrics/active` | Scoring UI / anchors |
| `GET` | `/rubrics`, `GET /rubrics/:version`, `POST /rubrics/publish` | Admin / `scoring.manage` |
| `GET` | `/reference-data` | Intake dropdowns |
| `PUT` | `/reference-data` | Admin |
| `GET` | `/gate1-config` | Claim labels / help for intake + Gate 1 UI |
| `PUT` | `/gate1-config` | Admin |

**Change notes.** Every write to organisation configuration — form publish, rubric publish, reference data, Gate 1, business calendar, task routing/SLAs, notification templates, retention policy — must include a non-empty `changeNote` (3–1000 characters), or the API returns `400`. The note is recorded in the audit log together with the old and new values (`description`, `before`, `after`, and `metadata.changes`).

### 4.4 Notifications (poll; no websockets)

| Method | Path |
|--------|------|
| `GET` | `/notifications?unread=1&limit=30` |
| `GET` | `/notifications/unread-count` → `{ count }` |
| `POST` | `/notifications/:id/read` |
| `POST` | `/notifications/read-all` |

Shell: poll unread count; bell / list page for all roles.

### 4.5 SLA / calendar / admin routing

| Method | Path | Who |
|--------|------|-----|
| `GET` / `PUT` | `/business-calendar` | All read; Admin write |
| `GET` | `/task-templates` | Admin — active + history |
| `POST` | `/task-templates/preview` | Admin — dry-run holders per department |
| `POST` | `/task-templates/publish` | Admin — `{ templates[], changeNote }` |
| `GET` / `PUT` | `/notification-templates` | Admin |
| `GET` / `PUT` | `/retention-policy` | Admin |
| `POST` | `/retention-policy/run` | Admin — run for current org |

Task routing is **config, not code**: admin maps each `taskType` → `requiredRoleKey` + `slaHours`. Preview before publish. A case is routed by the routing version it was submitted under (`Case.taskTemplateVersion`, stamped when its first task opens), so publishing affects only cases submitted afterwards. That includes tasks reopened by a send-back. Use **reassign** to move work already in flight. `enabled: false` on a row **skips** that gate: no task opens and the case passes it automatically. Only `SOLUTION_CLEARANCE`, the three `GATE1_*` tasks and the three `*_VALIDATION` tasks can be turned off (`skippableTaskTypes` on `GET /task-templates`); publishing a row that disables an assessment, `CIO_DECISION` or `REWORK` returns 400. `GET /cases/:id` returns `routing: { version, pinned, skippedTaskTypes }`, shown as the **Routing vN** chip on the case page. The same response carries `scoring: { version, activeVersion, isCurrent }` for the **Scored under rubric vN** chip. A case is stamped with its rubric (`rubricDefinitionVersion`) at its first BPO assessment and keeps it; only the explicit queue reprioritisation (audited) restamps it.

Intake validation lists every problem at once. `POST /cases/:id/submit` answers 400 with `issues: [{ field, message }]` (plus the older `missing` list). `field` is the form key (`title`, `projectType`, ...), `formData.<fieldId>` for a form-definition field, `gate1.<r1a|r1b|r2|r1aImplementationDate>` or `evidence.<categoryId>`. Labels come from the active form definition, so renamed or new fields need no code change on either side. The intake page highlights each flagged field and lists all messages in one pop-up; `frontend/src/mosaic/pages/intakeIssues.ts` runs the same checks before the request is sent.

Solution Clearance can **redirect** a request to something that already exists: `POST /cases/tasks/:id/complete` with `{ outcome: 'Redirected', solutionReference, reason? }` (`solutionReference` required, max 120 characters; a missing one returns 400 with `issues`). Only the `SOLUTION_CLEARANCE` task accepts it. The case becomes status `Redirected` (terminal, like Rejected): every open task is cancelled, nothing new opens, and it cannot be suspended or resubmitted. `GET /cases/:id` returns `redirect: { solutionReference, reason, redirectedAt, redirectedBy }`, shown as the **Existing solution** chip and an Overview block on the case page. The requester is emailed (`CASE_DECIDED`, status `Redirected`) and the audit log records `case.redirected`.

A request sent back for resubmission must come back **changed**. At send-back the disputed section is fingerprinted and stored as `resubmission.baseline` (a Gate 1 claim covers its answer, implementation date and its evidence files; `intake.justification` covers the whole intake). `POST /cases/submit` on that case answers 409 with `code: 'RESUBMISSION_UNCHANGED'`, `error`, `scopedSection` and `issues` (`[{ field: 'gate1.r1a', message }]` for a Gate 1 claim, `[]` for the problem statement) when the fingerprint still matches; nothing is saved and the case stays in Resubmission. Cases already in Resubmission before this shipped have no baseline and are not blocked.

Scoring tasks never pre-fill a score. A dimension is empty until the evaluator picks 0 to 5 (0 is a real score), unless the case already holds one being revised or approved; a reworked dimension starts empty. `BPO_ASSESSMENT` (five value dimensions), `EFFORT_ASSESSMENT` (two) and score rework refuse a missing, `null` or blank dimension with 400, `error` naming each one and `issues: [{ field: 'valueScores.<key>' | 'effortScores.<key>', message }]`. `null`, blank text and booleans are no longer read as 0 by `clampScore`.

The Financial Validator can change the financial score (PRD: "Financial/Value/Effort Validator ... edit a score with a mandatory reason"). `FINANCIAL_VALIDATION` accepts `{ outcome: 'Approved', financialScore?: 0-5, reason? }`; a `financialScore` different from the current one needs `reason` (400 with `issues` otherwise). The band-mapped score is kept in `financialScoreAmendment: { derivedScore, amendedScore, reason, amendedBy, amendedAt }` (shown on the Evaluation tab and in the decision record) and cleared when BPO re-estimates the amount or the financial score is sent back. The audit entry carries `financialScoreBefore/After/BandMapped`.

A changed value or effort score keeps the original. When a Value or Effort Validator changes a score on `VALUE_VALIDATION` / `EFFORT_VALIDATION` (reason required), `GET /cases/:id` returns `scoreAmendments: [{ section: 'value'|'effort', key, originalScore, originalBy, originalAt, amendedScore, reason, amendedBy, amendedAt }]`, one row per changed dimension (`originalBy` and `amendedBy` are populated users). The original is the first entered score, kept through later changes. A row is dropped if the score is put back to the original, or when the assessor enters that dimension again (BPO assessment, effort assessment, rework). `scoreEntries` holds who first entered each score. The Evaluation tab shows the original only for dimensions that have a row. The audit entry carries `scoreChanges: [{ key, before, after }]`, and the decision record lists each change. Scores recorded before this change have no row and no known first actor.

Calculated scores (value, effort, priority, and the financial score beside them) are shown to two decimal places with `formatScore` from the design-system tokens; the server rounds half up to two places. A case is fixed to a rubric version by whichever score is entered first (BPO or effort assessment) or by bulk import, and keeps it through send-backs and redos. If that rubric record cannot be found, completing a scoring task returns 409 instead of scoring under the active rubric. Only the explicit queue reprioritisation moves a case to a newer rubric, and it is audited.

Rubric bands must not overlap and must cover the whole scale; publishing returns 400 otherwise, naming the bands. Priority bands start at 0, each starts 0.01 above the one below, and the top ends at 5 (limits have at most two decimals). Financial bands are whole naira, start at 0, each starts 1 above the one below, and the highest band has no upper limit, stored as a maximum of `Number.MAX_SAFE_INTEGER` (the editor locks that field and shows "No upper limit", and sets it on load). Ranges include both ends, so bands that only touch overlap. The editor shows the same checks as you type (`settings/bandRules.ts`). A fractional naira amount that falls between two financial bands scores as the band below it.

### 4.6 Existing platform APIs still used

Keep using current auth, orgs, departments, roles, invites, users. Do **not** build the Mosaic case UI on `/projects*` analyze/review endpoints (v1). Rules admin (`/rules`) still matters for Gate 1 evidence rules. SEABaaS / Digital Product are soft `intakeRoute` tags on the case (not submission blocks); filter via `GET /cases?intakeRoute=seabaas|digital_product|standard`.

---

## 5. Suggested screen map

| Screen | Roles | APIs |
|--------|-------|------|
| My requests | Requester | `GET /cases`, drafts CRUD, `GET /cases/:id` |
| Intake wizard | Requester | `GET /form-definitions/active`, `GET /reference-data`, `GET /gate1-config`, draft/submit |
| Work queue | Gate 1 / Gate 2 / Solution Clearance | `GET /cases/work-queue`, task complete/send-back |
| Case view + task panel | All with access | `GET /cases/:id` + task mutations |
| CIO desk | Cio | Work queue filtered `CIO_DECISION` + decide payloads |
| Portfolio | Cio / viewers | `GET /cases/portfolio` |
| Decision PDF | Requester (own) / viewers | `GET /cases/:id/decision-record` |
| Notifications | All | `/notifications*` |
| Admin hub | Admin | reference data, templates, preview, forms, rubrics, calendar, retention |

Reuse one **Case chrome** (header, status, Gate 1 strip, scores, attachments, timeline). Swap the right-hand **task form** by `task.type`.

---

## 6. Backend modules (for debugging / contracts)

| Area | Path |
|------|------|
| Case HTTP | `backend/controllers/caseController.js`, `caseTaskController.js` |
| Admin HTTP | `backend/controllers/mosaicAdminController.js`, `formDefinitionController.js`, `rubricController.js`, `businessCalendarController.js`, `notificationController.js` |
| Routes | `backend/routes/api.js` |
| Models | `Case`, `CaseTask`, `CaseCounter`, `FormDefinition`, `RubricVersion`, `BusinessCalendar`, `Notification`, `NotificationTemplateSet`, `ReferenceData`, `TaskTemplateSet`, `Gate1Config`, `RetentionPolicy` |
| Workflow / SLA | `services/caseWorkflow.js`, `taskTemplateService.js`, `businessCalendar.js`, `businessCalendarService.js`, `slaScheduler.js` |
| Scoring / rank | `services/scoringEngine.js`, `portfolioRanking.js`, `valueProposalService.js`, `rubricService.js` |
| Rules / intake | `services/deterministicRuleEngine.js`, `utils/sanitizeCaseIntake.js`, `formDefinitionService.js`, `referenceDataService.js` |
| Notify | `services/notificationDispatcher.js`, `notificationTemplateService.js`, `EmailService.js` |
| Decision PDF | `services/decisionRecordService.js` |
| Roles seed | `services/governanceConfigService.js` |

Default task → role map (overridable via TaskTemplateSet): see `backend/services/taskTemplates.js`.

---

## 7. Frontend constraints checklist

1. **Post-login home differs by segment** (Requester / Gate shared queue / CIO / Admin); Gate roles share one queue UX.
2. **Requester lists only own cases** — rely on API filter; do not fetch portfolio or org-wide queues for Requester-only users.
3. Drive intake fields from **FormDefinition + reference data**, not hardcoded v1 initiative forms.
4. Scores shown as **system-calculated** totals (`valueScore`, `effortScore`, `priorityScore`, `band`, `globalRank`); humans enter/certify dimension inputs only.
5. Poll notifications; no websocket assumption.
6. Prefer design-system tokens when available; demo at `/v2-preview` is behavioural reference only.
7. **Analytics phase is deferred** — no dependency on chart APIs for MVP UI.

---

## 8. Quick smoke path for UI QA

1. Requester: draft → submit → see only own case on My requests.  
2. Solution Clearance: approve task → Gate 1 tasks open if claims Yes.  
3. BPO + Effort → validators → CIO.  
4. CIO approve → case on portfolio with `globalRank`; PDF downloads.  
5. CIO rework `scores.value.customerImpact` → Value validation reopens.  
6. Requester without `cases.view` cannot open another user’s case id.
