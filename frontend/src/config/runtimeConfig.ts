export type AppRuntimeConfig = {
    VITE_API_BASE_URL?: string;
    VITE_AD_LOGIN_RSA_PUBLIC_KEY?: string;
    VITE_PROD?: string | boolean;
    VITE_VERSION1_URL?: string;
};

declare global {
    interface Window {
        /** Canonical runtime-config global (deploy convention). */
        RUNTIME_CONFIG?: AppRuntimeConfig;
        /** Legacy alias kept for older bundles/mounted config files. */
        __APP_CONFIG__?: AppRuntimeConfig;
    }
}

/**
 * Read one key from the runtime config. window.RUNTIME_CONFIG wins; the legacy
 * window.__APP_CONFIG__ global is a fallback. Empty strings mean "not set".
 */
function readConfigValue<K extends keyof AppRuntimeConfig>(key: K): AppRuntimeConfig[K] | undefined {
    const fromRuntime = window.RUNTIME_CONFIG?.[key];
    if (fromRuntime !== undefined && fromRuntime !== '') return fromRuntime;

    const fromLegacy = window.__APP_CONFIG__?.[key];
    if (fromLegacy !== undefined && fromLegacy !== '') return fromLegacy;

    return undefined;
}

export function getRuntimeApiBaseUrl(): string | undefined {
    const raw = readConfigValue('VITE_API_BASE_URL');
    if (typeof raw !== 'string') return undefined;

    const trimmed = raw.trim().replace(/\/+$/, '');
    return trimmed || undefined;
}

export function getRuntimeAdLoginPublicKey(): string | undefined {
    const raw = readConfigValue('VITE_AD_LOGIN_RSA_PUBLIC_KEY');
    if (typeof raw !== 'string') return undefined;

    const trimmed = raw.trim();
    return trimmed || undefined;
}

function parseBooleanEnv(value: unknown): boolean | undefined {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return undefined;
}

/** Runtime prod flag from container config.js (QA/prod deploy). */
export function getRuntimeProdFlag(): boolean | undefined {
    return parseBooleanEnv(readConfigValue('VITE_PROD'));
}

/** URL of the Version 1 app, from container config.js when set at runtime. */
export function getRuntimeVersion1Url(): string | undefined {
    const raw = readConfigValue('VITE_VERSION1_URL');
    if (typeof raw !== 'string') return undefined;

    const trimmed = raw.trim();
    return trimmed || undefined;
}
