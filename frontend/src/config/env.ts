import { getRuntimeProdFlag, getRuntimeVersion1Url } from './runtimeConfig';

/**
 * Email/password auth (login, register, forgot password) is enabled only when
 * VITE_PROD is explicitly false. When VITE_PROD=true (prod/QA), AD login only.
 *
 * Resolution order: runtime config.js (container start) → Vite build-time env.
 */
const resolveEmailPasswordLoginEnabled = (): boolean => {
    const runtimeProd = getRuntimeProdFlag();
    if (runtimeProd === true) return false;
    if (runtimeProd === false) return true;

    return import.meta.env.VITE_PROD === 'false' || import.meta.env.VITE_PROD === false;
};

export const isEmailPasswordLoginEnabled = resolveEmailPasswordLoginEnabled();

const BUILD_TIME_VERSION1_URL =
    typeof import.meta.env.VITE_VERSION1_URL === 'string'
        ? import.meta.env.VITE_VERSION1_URL.trim()
        : '';

function isSafeNavigationUrl(url: string): boolean {
    try {
        const parsed = new URL(url, window.location.origin);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * Destination for the sidebar "Switch to Version 1" action.
 * Resolution order: runtime config.js (container start) → Vite build-time env.
 */
export function getVersion1Url(): string | undefined {
    const resolved = (getRuntimeVersion1Url() || BUILD_TIME_VERSION1_URL || '').trim();
    if (!resolved || !isSafeNavigationUrl(resolved)) return undefined;
    return resolved;
}
