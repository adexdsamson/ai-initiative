// Default for local dev; production containers overwrite this file at startup
// (docker-entrypoint.sh), or the platform mounts a generated file at this path.
window.RUNTIME_CONFIG = window.RUNTIME_CONFIG || {};
window.__APP_CONFIG__ = window.__APP_CONFIG__ || window.RUNTIME_CONFIG;
