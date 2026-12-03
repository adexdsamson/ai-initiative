#!/bin/sh
set -e

CONFIG_PATH="/usr/share/nginx/html/config.js"
API_URL="${VITE_API_BASE_URL:-${VITE_API_URL:-}}"
VITE_PROD_FLAG="${VITE_PROD:-}"
VERSION1_URL="${VITE_VERSION1_URL:-}"
# Provide the AD login RSA public key as a base64-encoded PEM (single line) so it
# stays a valid one-line JS string here; the frontend decodes it. Raw PEM with
# literal \n escapes also works.
# An explicit container env var wins. Otherwise use the key captured at image
# build from --build-arg or frontend/.env.
AD_LOGIN_PUBLIC_KEY="${VITE_AD_LOGIN_RSA_PUBLIC_KEY:-}"
if [ -z "$AD_LOGIN_PUBLIC_KEY" ] && [ -s /etc/nginx/ad-login-public-key ]; then
    AD_LOGIN_PUBLIC_KEY=$(cat /etc/nginx/ad-login-public-key)
fi

# Escape for a double-quoted JS string. CR/LF are stripped so a multiline PEM
# cannot break the generated file. Backslashes are escaped before quotes.
escape_js() {
    printf '%s' "$1" | tr -d '\r\n' | sed 's/\\/\\\\/g; s/"/\\"/g'
}

escaped=$(escape_js "$API_URL")
escaped_ad_key=$(escape_js "$AD_LOGIN_PUBLIC_KEY")
escaped_prod=$(escape_js "$VITE_PROD_FLAG")
escaped_version1=$(escape_js "$VERSION1_URL")

# If the platform mounted a generated config file over config.js (e.g. a
# ConfigMap projected into the pod), it is read-only: keep it as-is and skip
# generation. The file must define window.RUNTIME_CONFIG (and/or
# window.__APP_CONFIG__) with the VITE_* keys below.
if [ -e "$CONFIG_PATH" ] && [ ! -w "$CONFIG_PATH" ]; then
    printf 'config.js is mounted read-only; serving the platform-provided file as-is\n'
    exec nginx -g "daemon off;"
fi

# Empty strings mean "not set". The app then keeps the value baked from frontend/.env.
# printf (not an unquoted heredoc) so `$` and backticks in values are not expanded.
# RUNTIME_CONFIG is the canonical global (matches the deploy team's convention);
# __APP_CONFIG__ stays as an alias for older bundles.
printf 'window.RUNTIME_CONFIG = {\n  VITE_API_BASE_URL: "%s",\n  VITE_AD_LOGIN_RSA_PUBLIC_KEY: "%s",\n  VITE_PROD: "%s",\n  VITE_VERSION1_URL: "%s"\n};\nwindow.__APP_CONFIG__ = window.RUNTIME_CONFIG;\n' \
    "$escaped" \
    "$escaped_ad_key" \
    "$escaped_prod" \
    "$escaped_version1" \
    > "$CONFIG_PATH"

if [ -n "$AD_LOGIN_PUBLIC_KEY" ]; then
    ad_key_state=set
else
    ad_key_state='<empty>'
fi

printf 'runtime config written to %s\n' "$CONFIG_PATH"
printf 'VITE_API_BASE_URL=%s\n' "${API_URL:-<empty>}"
printf 'VITE_PROD=%s\n' "${VITE_PROD_FLAG:-<empty>}"
printf 'VITE_VERSION1_URL=%s\n' "${VERSION1_URL:-<empty>}"
printf 'VITE_AD_LOGIN_RSA_PUBLIC_KEY=%s\n' "$ad_key_state"

exec nginx -g "daemon off;"
