const AUTH_COOKIE_NAME = 'mosaic_auth';

const getJwtSecret = () => {
    const secret = typeof process.env.JWT_SECRET === 'string' ? process.env.JWT_SECRET.trim() : '';
    if (!secret || secret === 'default_secret') {
        throw new Error('JWT_SECRET is required and must not use a default placeholder');
    }
    return secret;
};

const validateJwtSecret = () => {
    getJwtSecret();
};

/** Default session lifetimes (overridable via env). Privileged accounts use a shorter window. */
const DEFAULT_USER_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const DEFAULT_ADMIN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

const parseDurationMs = (value, fallbackMs) => {
    if (value === undefined || value === null || value === '') return fallbackMs;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;

    const raw = String(value).trim();
    if (/^\d+$/.test(raw)) {
        const asNumber = Number(raw);
        return asNumber > 0 ? asNumber : fallbackMs;
    }

    const match = raw.match(/^(\d+)\s*(ms|s|m|h|d)$/i);
    if (!match) return fallbackMs;
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multipliers = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
    return amount * multipliers[unit];
};

/**
 * Session lifetimes the app supports. A configured value is rounded down to the
 * nearest entry, so the lifetime sent to clients is always one of these constants.
 */
const SESSION_TTL_CHOICES_MS = Object.freeze([
    15 * 60 * 1000,
    30 * 60 * 1000,
    1 * 60 * 60 * 1000,
    2 * 60 * 60 * 1000,
    4 * 60 * 60 * 1000,
    8 * 60 * 60 * 1000,
    12 * 60 * 60 * 1000,
    24 * 60 * 60 * 1000
]);

const toSupportedTtlMs = (requestedMs) => {
    let chosen = SESSION_TTL_CHOICES_MS[0];
    for (const choice of SESSION_TTL_CHOICES_MS) {
        if (choice <= requestedMs) chosen = choice;
    }
    return chosen;
};

const getUserSessionTtlMs = () => toSupportedTtlMs(
    parseDurationMs(process.env.AUTH_TOKEN_TTL_MS || process.env.AUTH_TOKEN_TTL, DEFAULT_USER_TTL_MS)
);

const getAdminSessionTtlMs = () => toSupportedTtlMs(
    parseDurationMs(process.env.AUTH_ADMIN_TOKEN_TTL_MS || process.env.AUTH_ADMIN_TOKEN_TTL, DEFAULT_ADMIN_TTL_MS)
);

/** @deprecated Prefer getUserSessionTtlMs / getAdminSessionTtlMs — kept for callers that expect a single constant. */
const AUTH_COOKIE_TTL_MS = getUserSessionTtlMs();

const msToJwtExpiresIn = (ms) => {
    const seconds = Math.max(60, Math.floor(ms / 1000));
    if (seconds % 3600 === 0) return `${seconds / 3600}h`;
    if (seconds % 60 === 0) return `${seconds / 60}m`;
    return `${seconds}s`;
};

const parseCookieHeader = (cookieHeader = '') => {
    return String(cookieHeader || '')
        .split(';')
        .map(part => part.trim())
        .filter(Boolean)
        .reduce((acc, part) => {
            const separatorIndex = part.indexOf('=');
            if (separatorIndex === -1) return acc;

            const key = part.slice(0, separatorIndex).trim();
            const value = part.slice(separatorIndex + 1).trim();
            if (!key) return acc;

            try {
                acc[key] = decodeURIComponent(value);
            } catch (error) {
                acc[key] = value;
            }
            return acc;
        }, {});
};

const getAuthCookieOptions = (ttlMs = getUserSessionTtlMs()) => {
    const isProduction = process.env.NODE_ENV === 'production';
    // SameSite=None requires Secure=true. Browsers reject None+insecure cookies, which breaks
    // local http dev (pnpm dev). Production cross-host deploys need None+Secure; localhost
    // cross-port (5173 → API) is same-site and works with Lax.
    const options = {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax',
        path: '/',
        maxAge: ttlMs
    };

    if (process.env.AUTH_COOKIE_DOMAIN) {
        options.domain = process.env.AUTH_COOKIE_DOMAIN;
    }

    return options;
};

const setAuthCookie = (res, token, ttlMs = getUserSessionTtlMs()) => {
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions(ttlMs));
};

const clearAuthCookie = (res) => {
    res.clearCookie(AUTH_COOKIE_NAME, {
        ...getAuthCookieOptions(),
        maxAge: undefined
    });
};

const extractTokenFromRequest = (req) => {
    const authorization = req.headers['authorization'];
    if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
        return authorization.slice('Bearer '.length).trim();
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    return cookies[AUTH_COOKIE_NAME] || null;
};

module.exports = {
    AUTH_COOKIE_NAME,
    AUTH_COOKIE_TTL_MS,
    SESSION_TTL_CHOICES_MS,
    clearAuthCookie,
    extractTokenFromRequest,
    getAdminSessionTtlMs,
    getAuthCookieOptions,
    getJwtSecret,
    getUserSessionTtlMs,
    msToJwtExpiresIn,
    parseCookieHeader,
    setAuthCookie,
    validateJwtSecret
};
