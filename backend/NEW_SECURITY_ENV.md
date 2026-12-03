# Security environment variables

Optional overrides introduced for session lifetime, rate limiting, and auth gates.  
If unset, the defaults below apply. Add these to `backend/.env` (or your deployment secrets).

## JWT secret

`JWT_SECRET` is **required**. The process will not start if it is missing or set to `default_secret`.
Login responses set the `mosaic_auth` httpOnly cookie only — the JWT is not returned in JSON.

## Email/password auth (dev only)

Register, email login, OTP, and password-reset routes are available in `development` / `test` by default.
In any other environment they return **404** unless `ENABLE_EMAIL_PASSWORD_AUTH=true`.

| Variable | Default | Description |
|---|---|---|
| `ENABLE_EMAIL_PASSWORD_AUTH` | on in development/test; off otherwise | Set `true` to allow email/password APIs outside local dev |

## CORS

In `production`, browser origins must be listed in `FRONTEND_URLS` and/or `FRONTEND_URL`.
An empty allowlist no longer permits every origin.

## Trust proxy

| Variable | Default | Description |
|---|---|---|
| `TRUST_PROXY` | `true` when `NODE_ENV=production` | Set `true` so rate limits use `X-Forwarded-For` behind Traefik/nginx |

## Session lifetime (`mosaic_auth` cookie + JWT)

Privileged sessions = Super Admin **or** Global Admin (`isAdmin`) on any organization.  
Cookie `maxAge` always matches the JWT expiry.

While the signed-in tab is visible and recently used, the UI calls `POST /auth/refresh` about halfway through the remaining lifetime and replaces the cookie. Idle tabs do not refresh, so the current cookie still expires. The 5-minute UI inactivity logout also clears it.

| Variable | Default | Sample | Description |
|---|---|---|---|
| `AUTH_TOKEN_TTL` | `8h` | `8h` | Session length for normal users |
| `AUTH_TOKEN_TTL_MS` | _(same as above)_ | `28800000` | Alternate: TTL in milliseconds (wins over `AUTH_TOKEN_TTL` if both set) |
| `AUTH_ADMIN_TOKEN_TTL` | `2h` | `2h` | Session length for privileged (admin) users |
| `AUTH_ADMIN_TOKEN_TTL_MS` | _(same as above)_ | `7200000` | Alternate: admin TTL in milliseconds |

**Accepted duration formats:** `2h`, `30m`, `90s`, `1d`, or a raw millisecond number (`7200000`).

**Supported session lengths:** `15m`, `30m`, `1h`, `2h`, `4h`, `8h`, `12h`, `24h`. Any other value is rounded down to the nearest supported length (minimum `15m`). For example, `3h` becomes `2h`.

```bash
# Example — production-tight admin window
AUTH_TOKEN_TTL=8h
AUTH_ADMIN_TOKEN_TTL=2h
```

---

## Rate limiting

Limits are **per client IP**, in-memory (per process). Behind a reverse proxy, ensure `X-Forwarded-For` / trust proxy is configured correctly so the real client IP is used.

When exceeded, the API returns **HTTP 429** with a JSON `{ "error": "..." }` body and standard `RateLimit-*` headers.

### Rate limit types

| Type | Env prefix | Applies to | Purpose |
|---|---|---|---|
| **Auth** | `AUTH_RATE_LIMIT_*` and `AUTH_ACCOUNT_RATE_LIMIT_*` | Login, register, OTP, password reset, AD auth endpoints | Stops credential stuffing / brute-force. The IP limit and the account limit both apply. |
| **Analyze** | `ANALYZE_RATE_LIMIT_*` | `POST /projects/analyze`, `analyze-async`, resubmit routes | Caps expensive AI analysis jobs |
| **API (general)** | `API_RATE_LIMIT_*` | All `/api/*` routes | Broad flood / scraping protection for the whole API |

Auth and Analyze limits are **additional** to the general API limit (a request can hit both).

### Variables

| Variable | Default | Sample | Description |
|---|---|---|---|
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | `900000` | Sliding window for auth limits per IP |
| `AUTH_RATE_LIMIT_MAX` | `30` | `30` | Max auth requests per IP per window |
| `AUTH_ACCOUNT_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | `900000` | Window for the per-account auth limit |
| `AUTH_ACCOUNT_RATE_LIMIT_MAX` | `8` | `8` | Max auth requests per IP + email/username per window |
| `ANALYZE_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | `900000` | Window for analysis limits |
| `ANALYZE_RATE_LIMIT_MAX` | `20` | `20` | Max analyze/resubmit requests per IP per window |
| `API_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | `900000` | Window for general API limits |
| `API_RATE_LIMIT_MAX` | `600` | `600` | Max `/api` requests per IP per window |

```bash
# Example — copy into backend/.env
AUTH_RATE_LIMIT_WINDOW_MS=900000
AUTH_RATE_LIMIT_MAX=30
ANALYZE_RATE_LIMIT_WINDOW_MS=900000
ANALYZE_RATE_LIMIT_MAX=20
API_RATE_LIMIT_WINDOW_MS=900000
API_RATE_LIMIT_MAX=600
```

### Which routes use which limiter?

- **Auth:** `/api/auth/login`, `/register`, `/verify`, `/resend-otp`, `/forgot-password`, `/reset-password`, `/auth/ad/*`
- **Analyze:** `/api/projects/analyze`, `/analyze-async`, `/:id/resubmit`, `/:id/resubmit-async`
- **API:** everything under `/api` (including health, once mounted under that prefix)

---

## Quick copy-paste block

```bash
# Sessions
AUTH_TOKEN_TTL=8h
AUTH_ADMIN_TOKEN_TTL=2h

# Rate limits (milliseconds / counts)
AUTH_RATE_LIMIT_WINDOW_MS=900000
AUTH_RATE_LIMIT_MAX=30
ANALYZE_RATE_LIMIT_WINDOW_MS=900000
ANALYZE_RATE_LIMIT_MAX=20
API_RATE_LIMIT_WINDOW_MS=900000
API_RATE_LIMIT_MAX=600
```
