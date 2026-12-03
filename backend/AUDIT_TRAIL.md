# Audit Trail

Platform-wide record of significant activity, visible only to **superadmin** users.

## What it captures

Each audit record stores:

- `action` / `category` — machine ids from `utils/auditActions.js` (e.g. `auth.login.success`, category `auth`).
- `status` — `success` or `failure`.
- `actor` — `{ user, email, username, isSuperAdmin }` snapshot of who performed the action.
- `organization` / `organizationName` — the org the action occurred in (null for platform-level events like login).
- `target` — `{ type, id, label }` of the resource acted upon.
- `description` — human-readable summary shown in the UI.
- `metadata` — extra non-sensitive context (sanitized).
- `requestId` — request correlation id (aids tracing; not sensitive).
- `timestamp`.

### Privacy

The audit trail **never** stores IP addresses, user-agent/device info, passwords, tokens, OTPs, secrets, or keys.
`services/auditLogger.js` runs every `metadata` object through `sanitizeMetadata`, which recursively strips
sensitive keys (see `SENSITIVE_SUBSTRING_PATTERNS` / `SENSITIVE_EXACT_PATTERNS`) and caps string length and depth.

## Instrumented events

| Category | Examples |
| --- | --- |
| Authentication | register, OTP verified, login success/failure, AD login success/failure, logout, password reset requested/completed |
| Users | profile updated, roles updated, Global Admin granted/revoked |
| Organizations | created, updated, logo updated/removed |
| Departments | created, deleted |
| Roles | created, updated, deleted |
| Policies | workflow updated/reset, scoring updated |
| Rules | created, updated, deleted, system bulk update |
| Initiatives | submitted, resubmitted, overridden, governance/executive/CoE review, deleted |
| Invites | sent, accepted, declined, revoked |

Logging is **fire-and-forget**: `recordAudit()` never throws into the request path; persistence failures are logged via pino and do not affect the user response.

## API (superadmin only)

All routes require a valid session **and** superadmin (`requireSuperAdmin` middleware — reloads the flag from the DB, does not trust the JWT). No organization context is required, so the endpoints work across all tenants.

- `GET /api/audit-logs` — paginated list.
  Query params: `organizationId` (`all` or an org id), `category`, `action`, `status`, `actorEmail`, `search`, `from`, `to` (dates), `page`, `limit` (max 100).
  Returns `{ items, total, page, limit, totalPages }`.
- `GET /api/audit-logs/export.csv` — same filters (except paging); streams a CSV with formula-injection guards. Capped at 50,000 rows.
- `GET /api/audit-logs/meta` — filter catalog: `{ categories, statuses, organizations }`.

## Frontend

- Route: `/admin/audit-trail`, guarded by `SuperAdminRoute` in `App.tsx`. A sidebar link appears only for superadmins.
- Page: `pages/AuditTrail.tsx` — filterable table, pagination, and a **Download CSV** button (honors the active filters).
- **Default view:** the organization filter defaults to the currently selected organization to avoid confusion, with an **All organizations** option. If the active org is not present in the catalog, it falls back to "All".

## Tests

`tests/auditLogger.test.js` covers the sanitizer (sensitive-key detection, IP/user-agent removal, depth/length caps) and actor resolution.

```bash
cd backend && node --test tests/auditLogger.test.js
```
