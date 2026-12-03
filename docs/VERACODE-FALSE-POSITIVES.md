# Veracode retest — likely false positives

Use this when a finding remains after remediation. These patterns are common Veracode static-analysis limits, not unfixed vulnerabilities.

---

## 1. CRLF / Log forging (CWE-117) — `promoteOrgAdmin.js`

**Why it may still flag:** Untrusted values (e.g. org name) still flow into `console.log`. Custom sanitizers are often **not** treated as cleansers, so the sink stays “tainted.”

**Why it’s safe:** CR/LF and control characters are stripped before logging. This is a **CLI admin script**, not a user-facing HTTP path. Output goes to the operator’s terminal, not a shared web log viewer.

**Ask tester to:** Pass as mitigated / FP — neutralization present; not an application runtime log channel.

---

## 2. XSS sink - IMproper neutralization of script related HTML tags in dashboard.tsx - Line 207

Why it’s not XSS (for the tester):

Not an HTML response sink — This assigns a navigation URL in the browser SPA; it does not write attacker HTML/JS into the document.
Relative path only — The URL always starts with /projects/, so it cannot become a javascript: / data: XSS vector.

onClick={() => window.location.href = `/projects/${p._id}`}

## 2. Cleartext Storage of Sensitive Information (CWE ID 312)(2 flaws) in logger.js 145 and testWeaviate.js 96
logger.js issue explained already.

testWeviate is a false positive because the logs show non sensitive info. Other sensitive info in the script might be causing the issue.

## 2. Hard-coded credentials (CWE-798) — `externalAuthCrypto.test.js`

**Why it may still flag:** Test payloads or property names like `password` / `token`, or any string near crypto APIs, are often labeled “credentials” even when values are **runtime-generated** (`crypto.randomBytes`) and never used for real auth.

**Why it’s safe:** File is a **unit test only**. Keys/IVs/payloads are ephemeral test data for encrypt/decrypt roundtrips. Not shipped as production secrets; not used to authenticate anything.

**Ask tester to:** Pass as FP — test code, no production credential.

---

## 3. Directory traversal (CWE-73) — `organizationController.js` (`serveLogo`)

**Why it may still flag:** Any filesystem read whose path is derived from `req.params` stays flagged if Veracode doesn’t recognize the validation. Custom allowlists / `path.basename` / containment checks are frequently ignored.

**Why it’s safe:** Filename must match `^[A-Za-z0-9._-]+$`, must equal `basename` (no `../`), and resolved path must stay under `uploads/logos`. Serving uses a contained read, not an open path join to arbitrary locations.

**Ask tester to:** Pass as mitigated — allowlist + directory containment enforced before read.

---

## 4. SSRF (CWE-918) — frontend pages (`AdminUsers`, `Invites`, `Onboarding`, `ProjectDetail`, `InitiativeIntake`)

**Why it may still flag:** Axios/fetch calls that put an ID into a URL are classified as SSRF whenever the ID is “untrusted,” even on the **browser**.

**Why it’s safe / not SSRF:**
- These run **in the user’s browser**, not on the server.
- URLs are **relative** (`/departments/...`, `/projects/...`) against a fixed API `baseURL`.
- IDs are allowlisted (Mongo ObjectId / UUID / safe key) and passed through `encodeURIComponent`.
- Absolute / protocol-relative URLs are rejected by the Axios interceptor.
- True SSRF requires the **server** fetching attacker-controlled destinations; that does not happen here.

**Ask tester to:** Pass as FP — client-side relative API calls, not server-side request forgery.

---

## Summary for sign-off

| Finding | Typical Veracode miss | Reality |
|--------|------------------------|---------|
| CWE-117 | Custom log sanitize not recognized | CR/LF neutralized; CLI only |
| CWE-798 | Test literals / field names | Test-only; no real secrets |
| CWE-73 | Custom path validation not recognized | Allowlist + logos-dir containment |
| CWE-918 | Any dynamic URL segment = SSRF | Browser → fixed API host; not SSRF |

Remediation is already in the codebase; remaining hits are **static-analysis false positives / unrecognized mitigation**, suitable for manual pass with the notes above.
