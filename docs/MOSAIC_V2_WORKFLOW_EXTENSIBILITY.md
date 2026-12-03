# Mosaic v2 — Workflow extensibility (send-back / rework)

Status: notes for later review (captured from implementation discussion).  
Related: rework cascade + producer reopen (`caseWorkflow.openScopedRework`), task templates, TaskPanel.

## Summary

Send-back / rework flows are **not fully dynamic**. Remapping **roles** onto **existing** task types via admin task templates is supported. Adding **new task types** or **scoped sections** without code changes will break or no-op.

---

## What *is* configurable today

| Concern | How it works |
| --- | --- |
| **Role key per known task type** | Admin `TaskTemplateSet` overrides `requiredRoleKey` / SLA. `createTask` reads `getActiveTemplateMap`, so renaming “who does BPO” in config still works. |
| **Assignee on rework** | Uses last `completedBy` for the producer task type, not a hardcoded user list — follows whoever actually completed that work. |
| **Queue / act auth** | Uses the task document’s `requiredRoleKey` + optional `assignee` (assignee-only when set), not a fixed role list in the controller. |

**Safe today:** piping a new catalog role onto an existing type (e.g. BPO → another role key).

---

## What is still static

| Layer | Hardcoded surface | Why it matters |
| --- | --- | --- |
| `CaseTask` model | `TASK_TYPES` enum | Unknown types cannot be persisted. |
| `caseWorkflow.js` | `derivedOpenTaskTypes` / `advanceStatus` | Controls when each type opens and status advances. |
| `caseTaskController.js` | `SEND_BACK_SECTION_BY_TASK` | Which validator may send back which `scopedSection`. |
| `caseWorkflow.js` | `SECTION_REOPEN` / `SECTION_BLOCKS_TASK` / `SECTION_OWNER` | Draft vs reopen which producer; cascade targets; legacy REWORK owner map. |
| `caseTaskController.js` | `completeTask` switch | Payload shape and side effects per type. |
| Frontend `TaskPanel` | Forms + `SEND_BACK_TASK_TYPES` / section lists | UI allowlist and complete payloads per type. |

**Not safe without code:** adding a new task type or scoped section as a config-only change. Expect enum rejection, unknown send-back section (400), missing reopen target, or no UI form.

### Current Gate 1 / “higher” validator behaviour (for context)

- Gate 1 validators may only send back **their** claim (`gate1.r1a` / `r1b` / `r2`). That path returns the case to **Draft** for requester edit + resubmit (full downstream clear).
- Later stages (financial / effort / value / CIO) are locked to **their** score sections; they **cannot** currently send a `gate1.*` rework (API 400 even if the UI dropdown lists it).

---

## Suggested fix (for later)

Introduce a **single shared workflow config** (code module first; optionally admin-editable later) that both backend and TaskPanel consume, instead of parallel hardcoded maps.

### Proposed shape (illustrative)

```ts
type ScopedSectionConfig = {
  section: string;                    // e.g. 'scores.financial'
  label: string;
  /** Task types allowed to request send-back / CIO rework for this section */
  sendBackFrom: string[];             // e.g. ['FINANCIAL_VALIDATION', 'CIO_DECISION']
  /** What to reopen */
  reopen:
    | { kind: 'draft' }               // requester intake
    | { kind: 'task'; type: string }; // producer task type
  /** Fields / certs to clear (or a named cascade level) */
  cascade: 'intake' | 'gate1' | 'gate2-assessment' | 'gate2-validation' | 'scores-value' | ...;
};
```

Companion pieces:

1. **Task type registry** — replace scattered switches with per-type handlers (or a map of `complete` / `sendBackAllowed` / `formKind`: `bpo` | `effort` | `value` | `gate1` | `cio` | `none`).
2. **One export** used by:
   - `openScopedRework` / `SEND_BACK` validation
   - `derivedOpenTaskTypes` (or keep status machine separate but section→producer linked)
   - Frontend TaskPanel (section dropdown filtered by `task.type`, form by `formKind`)
3. **Admin later (optional)** — versioned config document; until then, a single `workflowSections.js` (and mirrored TS types or generated JSON) is enough to stop drift.
4. **Extending `TASK_TYPES`** — still a deliberate release (schema enum + template seed), but section/send-back/reopen wiring should not require editing four files by hand.

### Acceptance criteria when done

- Adding a new **scoped section** that reopens an **existing** producer type is a config (or one-registry) change only.
- TaskPanel send-back options are **derived** from config for the open task type (no full static dropdown that the API rejects).
- Role remapping via templates remains unchanged.
- New **task types** still need a handler/`formKind`, but discovery of “what breaks” is one file, not six.

---

## Key file pointers

- `backend/services/caseWorkflow.js` — `SECTION_*`, `openScopedRework`, status/task derivation  
- `backend/controllers/caseTaskController.js` — `SEND_BACK_SECTION_BY_TASK`, complete / send-back  
- `backend/services/taskTemplates.js` + `taskTemplateService.js` — role/SLA overrides  
- `backend/models/CaseTask.js` — `TASK_TYPES` enum  
- `frontend/src/mosaic/components/TaskPanel.tsx` — UI allowlists and forms  

---

## Out of scope for this note

- Implementing the registry  
- Making Gate 2 / CIO able to send back to `gate1.*` / intake (product decision; would be a config row if/when approved)
