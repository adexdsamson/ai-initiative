# External AD Auth Environment Variables

Set `ENABLE_AD_AUTH=true` to enable AD endpoints.

`POST /api/auth/ad/login` is the only AD route. AD login errors return a fixed message and code (for example `AD_CREDENTIALS_INVALID`); the provider's own messages and response bodies are written to the server logs only.

For `EXTERNAL_AUTH_*_SECRET` and `EXTERNAL_AUTH_*_IV` only: surrounding ASCII `"` or `'` are stripped after trim (up to two layers), so values pasted as `"..."` in `.env` or Compose still decode to the correct byte length.

Required variables when AD auth is enabled:

- `EXTERNAL_AUTH_BASE_URL`
- `EXTERNAL_AUTH_APP_EMAIL`
- `EXTERNAL_AUTH_APP_PASSWORD`
- `EXTERNAL_AUTH_X_API_KEY` — sent as the **`XApiKey`** HTTP header on VerifyToken only (no `X-Api-Key` alias). Surrounding `"` / `'` in `.env` are stripped automatically.
- `EXTERNAL_AUTH_INIT_SECRET`
- `EXTERNAL_AUTH_INIT_IV`
- `EXTERNAL_AUTH_USAGE_SECRET`
- `EXTERNAL_AUTH_USAGE_IV`
- `EXTERNAL_AUTH_VERIFY_SECRET`
- `EXTERNAL_AUTH_VERIFY_IV`

Optional variables:

- `EXTERNAL_AUTH_VERIFY_TOKEN_PATH` — path appended to `EXTERNAL_AUTH_BASE_URL` for OneToken verification (default: `/VerifyToken`). If the provider serves this under `/api`, set e.g. `/api/VerifyToken`.
- `EXTERNAL_AUTH_TIMEOUT_MS` (default: `12000`)
- `EXTERNAL_AUTH_TOKEN_TTL_MS` (default: `480000`)
- `EXTERNAL_AUTH_INIT_KEY_ENCODING` (`utf8`, `base64`, `hex`)
- `EXTERNAL_AUTH_INIT_IV_ENCODING` (`utf8`, `base64`, `hex`)
- `EXTERNAL_AUTH_USAGE_KEY_ENCODING` (`utf8`, `base64`, `hex`)
- `EXTERNAL_AUTH_USAGE_IV_ENCODING` (`utf8`, `base64`, `hex`)
- `EXTERNAL_AUTH_VERIFY_KEY_ENCODING` (`utf8`, `base64`, `hex`)
- `EXTERNAL_AUTH_VERIFY_IV_ENCODING` (`utf8`, `base64`, `hex`)

## AD login payload/response encryption (browser <-> backend)

To keep AD login credentials out of the browser network tab in readable form, the
`POST /api/auth/ad/login` request **and** response are encrypted between the browser
and this backend using **hybrid encryption**:

- The browser generates a one-time **AES-256-GCM** session key, encrypts the login
  payload with it, and wraps that session key with the backend's **RSA public key**
  (RSA-OAEP, SHA-256).
- The backend unwraps the session key with its **RSA private key**, decrypts the
  payload, runs the normal external-auth flow, then reuses the same session key to
  AES-256-GCM encrypt the response.

Only the **public** key is exposed to the browser; the private key and all
`EXTERNAL_AUTH_*` provider keys never leave the backend. This is a layer on top of
TLS, which remains the primary transport-security control.

### Env vars

Backend:

- `AD_LOGIN_RSA_PRIVATE_KEY` — RSA private key (PKCS#8 PEM). May be provided as a raw
  PEM, a PEM with literal `\n` escapes, or a base64-encoded PEM (recommended for
  single-line `.env`/Compose values). Only **required** (and validated at startup)
  when `AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD=true`.
- `AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD` — `true` to reject plaintext AD login bodies
  (strict mode). Default/unset keeps the backend backward-compatible: it accepts both
  encrypted and legacy plaintext bodies and does **not** require the RSA key.

Frontend (`frontend/.env`, `frontend/.env.production`, or the container runtime):

- `VITE_AD_LOGIN_RSA_PUBLIC_KEY` — the matching RSA **public** key (SPKI PEM or
  base64-encoded PEM). When empty/unset, the frontend sends plaintext (legacy) — so
  set it in lockstep with the backend private key. Safe to expose (public by design).

### Generate a key pair

```sh
# 2048-bit RSA private key (PKCS#8 PEM)
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out ad_login_private.pem

# Matching public key (SPKI PEM)
openssl rsa -in ad_login_private.pem -pubout -out ad_login_public.pem

# Optional: single-line base64 forms for .env values (prints to the terminal;
# does not modify the .pem files). Run these after generating the keys above.

# Linux (GNU base64) — -w0 disables line wrapping:
base64 -w0 ad_login_private.pem   # -> AD_LOGIN_RSA_PRIVATE_KEY
base64 -w0 ad_login_public.pem    # -> VITE_AD_LOGIN_RSA_PUBLIC_KEY

# macOS (BSD base64) — no -w flag; -i reads the file and outputs a single line:
base64 -i ad_login_private.pem    # -> AD_LOGIN_RSA_PRIVATE_KEY
base64 -i ad_login_public.pem     # -> VITE_AD_LOGIN_RSA_PUBLIC_KEY

# Write straight to a file instead of copying from the terminal (either OS):
base64 -i ad_login_private.pem > ad_login_private.b64   # macOS
base64 -w0 ad_login_private.pem > ad_login_private.b64  # Linux
```

Rollout: deploy with `AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD` unset while both the
frontend public key and backend private key are put in place, verify AD login works
end-to-end, then set `AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD=true` to enforce encryption.