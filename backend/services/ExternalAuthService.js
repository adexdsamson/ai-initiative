const axios = require('axios');
const crypto = require('crypto');
const { logger } = require('../lib/logger');
const { normalizeServiceAccessToken } = require('../utils/serviceAccessToken');
const {
    encryptBase64AesCbc,
    encryptHexAesCbc,
    decryptBase64AesCbc,
    decryptHexAesCbc,
    normalizeEncoding
} = require('../utils/externalAuthCrypto');

/**
 * Strip surrounding ASCII quotes often pasted into .env / compose files (e.g. KEY="abc").
 * Applies up to two peels so values like "\"secret\"" still normalize safely.
 */
function normalizeExternalAuthCryptoEnvValue(value) {
    let s = typeof value === 'string' ? value.trim() : '';
    for (let i = 0; i < 2; i++) {
        const len = s.length;
        if (
            len >= 2
            && ((s[0] === '"' && s[len - 1] === '"')
                || (s[0] === "'" && s[len - 1] === "'"))
        ) {
            s = s.slice(1, -1).trim();
        } else {
            break;
        }
    }
    return s;
}

function readEnv(name, required = true) {
    const value = process.env[name];
    if (required && (!value || !String(value).trim())) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value ? String(value).trim() : '';
}

function readEnvCrypto(name, required = true) {
    const raw = process.env[name];
    if (required && (!raw || !String(raw).trim())) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return raw ? normalizeExternalAuthCryptoEnvValue(String(raw)) : '';
}

/** Strips surrounding quotes from .env values (same rules as crypto secrets). */
function readEnvPlain(name, required = true) {
    const raw = process.env[name];
    if (required && (!raw || !String(raw).trim())) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return raw ? normalizeExternalAuthCryptoEnvValue(String(raw)) : '';
}

function buildExternalAuthConfig() {
    const cfg = {
        enabled: String(process.env.ENABLE_AD_AUTH || '').trim().toLowerCase() === 'true',
        baseUrl: readEnv('EXTERNAL_AUTH_BASE_URL').replace(/\/+$/, ''),
        appEmail: readEnv('EXTERNAL_AUTH_APP_EMAIL'),
        appPassword: readEnv('EXTERNAL_AUTH_APP_PASSWORD'),
        xApiKey: readEnvPlain('EXTERNAL_AUTH_X_API_KEY'),
        timeoutMs: Number(process.env.EXTERNAL_AUTH_TIMEOUT_MS || 12000),
        init: {
            secret: readEnvCrypto('EXTERNAL_AUTH_INIT_SECRET'),
            iv: readEnvCrypto('EXTERNAL_AUTH_INIT_IV'),
            keyEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_INIT_KEY_ENCODING || 'utf8'),
            ivEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_INIT_IV_ENCODING || 'utf8'),
            keyBits: 128
        },
        usage: {
            secret: readEnvCrypto('EXTERNAL_AUTH_USAGE_SECRET'),
            iv: readEnvCrypto('EXTERNAL_AUTH_USAGE_IV'),
            keyEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_USAGE_KEY_ENCODING || 'utf8'),
            ivEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_USAGE_IV_ENCODING || 'utf8'),
            keyBits: 256
        },
        verify: {
            secret: readEnvCrypto('EXTERNAL_AUTH_VERIFY_SECRET'),
            iv: readEnvCrypto('EXTERNAL_AUTH_VERIFY_IV'),
            keyEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_VERIFY_KEY_ENCODING || 'utf8'),
            ivEncoding: normalizeEncoding(process.env.EXTERNAL_AUTH_VERIFY_IV_ENCODING || 'utf8'),
            keyBits: 128
        }
    };
    if (!Number.isFinite(cfg.timeoutMs) || cfg.timeoutMs <= 0) {
        throw new Error('EXTERNAL_AUTH_TIMEOUT_MS must be a positive number');
    }
    return cfg;
}

function getBufferByteLength(value, encoding) {
    try {
        if (typeof value !== 'string') return 0;
        return Buffer.from(value.trim(), encoding).length;
    } catch (_) {
        return -1;
    }
}

function getExternalAuthConfigDiagnostics() {
    const diagnostics = {
        enabled: String(process.env.ENABLE_AD_AUTH || '').trim().toLowerCase() === 'true',
        baseUrlSet: Boolean(String(process.env.EXTERNAL_AUTH_BASE_URL || '').trim()),
        appEmailSet: Boolean(String(process.env.EXTERNAL_AUTH_APP_EMAIL || '').trim()),
        appPasswordSet: Boolean(String(process.env.EXTERNAL_AUTH_APP_PASSWORD || '').trim()),
        xApiKeySet: Boolean(readEnvPlain('EXTERNAL_AUTH_X_API_KEY', false)),
        xApiKeyLength: readEnvPlain('EXTERNAL_AUTH_X_API_KEY', false).length,
        timeoutMs: Number(process.env.EXTERNAL_AUTH_TIMEOUT_MS || 12000)
    };

    const sections = [
        { key: 'INIT', keyBits: 128 },
        { key: 'USAGE', keyBits: 256 },
        { key: 'VERIFY', keyBits: 128 }
    ];

    sections.forEach(({ key, keyBits }) => {
        const keyEncoding = normalizeEncoding(process.env[`EXTERNAL_AUTH_${key}_KEY_ENCODING`] || 'utf8');
        const ivEncoding = normalizeEncoding(process.env[`EXTERNAL_AUTH_${key}_IV_ENCODING`] || 'utf8');
        const secret = normalizeExternalAuthCryptoEnvValue(
            String(process.env[`EXTERNAL_AUTH_${key}_SECRET`] || '')
        );
        const iv = normalizeExternalAuthCryptoEnvValue(
            String(process.env[`EXTERNAL_AUTH_${key}_IV`] || '')
        );
        diagnostics[key.toLowerCase()] = {
            keyEncoding,
            ivEncoding,
            expectedKeyBytes: keyBits / 8,
            expectedIvBytes: 16,
            keyBytes: getBufferByteLength(secret, keyEncoding),
            ivBytes: getBufferByteLength(iv, ivEncoding),
            keySet: Boolean(secret),
            ivSet: Boolean(iv)
        };
    });

    return diagnostics;
}

function validateExternalAuthConfigIfEnabled() {
    const enabled = String(process.env.ENABLE_AD_AUTH || '').trim().toLowerCase() === 'true';
    if (!enabled) return null;
    return buildExternalAuthConfig();
}

function resolveVerifyTokenPath() {
    const raw = normalizeExternalAuthCryptoEnvValue(
        String(process.env.EXTERNAL_AUTH_VERIFY_TOKEN_PATH || '/VerifyToken').trim()
    );
    const pathStr = raw || '/VerifyToken';
    return pathStr.startsWith('/') ? pathStr : `/${pathStr}`;
}

function summarizeUpstreamResponseData(data) {
    if (data === undefined || data === null) return '';
    if (typeof data === 'string') return data.slice(0, 600);
    try {
        return JSON.stringify(data).slice(0, 600);
    } catch (_) {
        return String(data).slice(0, 600);
    }
}

/**
 * Pull stable fields from upstream JSON/HTML-ish bodies so the API can return them to the frontend.
 */
function parseUpstreamBodyForClient(data) {
    const upstreamBodyPreview = summarizeUpstreamResponseData(data) || undefined;
    let parsed = null;
    if (typeof data === 'string') {
        try {
            parsed = JSON.parse(data);
        } catch (_) {
            parsed = null;
        }
    } else if (data && typeof data === 'object') {
        parsed = data;
    }

    const out = {
        upstreamBodyPreview,
        providerMessage: undefined,
        providerCode: undefined,
        providerErrors: undefined,
        providerDescription: undefined
    };

    if (!parsed) {
        if (upstreamBodyPreview) {
            out.providerMessage = upstreamBodyPreview.slice(0, 500);
        }
        return out;
    }

    out.providerMessage =
        parsed.message
        || parsed.Message
        || parsed.title
        || parsed.Title
        || parsed.error
        || parsed.Error
        || parsed.responseDescription
        || parsed.ResponseDescription
        || parsed.detail
        || parsed.Detail;

    out.providerCode = parsed.responseCode || parsed.ResponseCode || parsed.code || parsed.Code;
    out.providerDescription = parsed.responseDescription || parsed.ResponseDescription;

    if (parsed.errorData !== undefined) {
        out.providerErrors = parsed.errorData;
    }
    if (parsed.errors !== undefined && out.providerErrors === undefined) {
        out.providerErrors = parsed.errors;
    }

    if (!out.providerMessage && upstreamBodyPreview) {
        out.providerMessage = upstreamBodyPreview.slice(0, 500);
    }

    return out;
}

function safeJsonParseValue(value) {
    if (typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch (_) {
        return value;
    }
}

function formatDecryptedPayloadForClient(payload) {
    if (payload === null || payload === undefined) return null;
    if (typeof payload === 'string') return payload.trim() || null;

    if (typeof payload === 'object') {
        const message = payload.message
            || payload.Message
            || payload.error
            || payload.Error
            || payload.responseDescription
            || payload.ResponseDescription
            || payload.detail
            || payload.Detail;
        if (message && String(message).trim()) {
            return String(message).trim();
        }
        try {
            return JSON.stringify(payload);
        } catch (_) {
            return String(payload);
        }
    }

    return String(payload);
}

function tryDecryptVerifyTokenBody(encryptedHex, authConfig) {
    if (!encryptedHex || typeof encryptedHex !== 'string') return null;
    try {
        const decrypted = decryptHexAesCbc(encryptedHex, {
            key: authConfig.verify.secret,
            iv: authConfig.verify.iv,
            keyEncoding: authConfig.verify.keyEncoding,
            ivEncoding: authConfig.verify.ivEncoding,
            keyBits: authConfig.verify.keyBits
        });
        return safeJsonParseValue(decrypted);
    } catch (_) {
        return null;
    }
}

function tryDecryptAdLoginBody(encryptedBase64, authConfig) {
    if (!encryptedBase64 || typeof encryptedBase64 !== 'string') return null;
    try {
        const decrypted = decryptBase64AesCbc(encryptedBase64, {
            key: authConfig.usage.secret,
            iv: authConfig.usage.iv,
            keyEncoding: authConfig.usage.keyEncoding,
            ivEncoding: authConfig.usage.ivEncoding,
            keyBits: authConfig.usage.keyBits
        });
        return safeJsonParseValue(decrypted);
    } catch (_) {
        return null;
    }
}

function buildUpstreamPresentation(step, responseBody, authConfig = null) {
    let decryptedPayload = null;

    if (authConfig && responseBody && typeof responseBody === 'object') {
        if (step === 'VerifyToken' && typeof responseBody.data === 'string') {
            decryptedPayload = tryDecryptVerifyTokenBody(responseBody.data, authConfig);
        } else if (step === 'AdLogin' && typeof responseBody.response === 'string') {
            decryptedPayload = tryDecryptAdLoginBody(responseBody.response, authConfig);
        }
    }

    const presentation = decryptedPayload != null
        ? parseUpstreamBodyForClient(decryptedPayload)
        : parseUpstreamBodyForClient(responseBody);

    if (decryptedPayload != null) {
        presentation.providerDecrypted = decryptedPayload;
        presentation.upstreamBodyPreview = summarizeUpstreamResponseData(decryptedPayload) || undefined;
        const formatted = formatDecryptedPayloadForClient(decryptedPayload);
        if (formatted) {
            presentation.providerMessage = formatted;
        }
    }

    return presentation;
}

async function externalAuthPost(http, step, relativePath, body, axiosConfig = {}, authConfig = null) {
    const urlPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
    try {
        return await http.post(urlPath, body, axiosConfig);
    } catch (err) {
        const isAxiosErr = typeof axios.isAxiosError === 'function'
            ? axios.isAxiosError(err)
            : Boolean(err?.isAxiosError);
        if (!isAxiosErr) throw err;

        const status = err.response?.status ?? 'NA';
        const responseBody = err.response?.data;
        const summary = summarizeUpstreamResponseData(responseBody);
        const base = String(http.defaults.baseURL || '').replace(/\/+$/, '');
        const reqUrl = `${base}${urlPath}`;

        logger.warn(
            {
                step,
                reqUrl,
                status,
                summary,
                axiosCode: err.code
            },
            'External auth upstream HTTP error'
        );

        const wrapped = new Error('AD_UPSTREAM_HTTP');
        wrapped.step = step;
        wrapped.httpStatus = status;
        wrapped.summary = summary;
        wrapped.reqUrl = reqUrl;
        wrapped.presentation = buildUpstreamPresentation(step, responseBody, authConfig);
        throw wrapped;
    }
}

class ExternalAuthService {
    constructor(config = buildExternalAuthConfig(), httpClient) {
        this.config = config;
        this.http = httpClient || axios.create({
            baseURL: this.config.baseUrl,
            timeout: this.config.timeoutMs,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    static correlationId() {
        return crypto.randomUUID();
    }

    static safeJsonParse(value) {
        if (typeof value !== 'string') return value;
        try {
            return JSON.parse(value);
        } catch (_) {
            return value;
        }
    }

    async serviceLogin() {
        const startedAt = Date.now();
        const payload = JSON.stringify({
            email: this.config.appEmail,
            password: this.config.appPassword
        });

        const encrypted = encryptBase64AesCbc(payload, {
            key: this.config.init.secret,
            iv: this.config.init.iv,
            keyEncoding: this.config.init.keyEncoding,
            ivEncoding: this.config.init.ivEncoding,
            keyBits: this.config.init.keyBits
        });

        const { data } = await externalAuthPost(
            this.http,
            'UserProfileLogin',
            '/api/UserProfile/login',
            { request: encrypted },
            { headers: { 'X-Correlation-Id': ExternalAuthService.correlationId() } },
            this.config
        );
        const encryptedResponse = data?.response;
        if (!encryptedResponse) throw new Error('AD_SERVICE_AUTH_FAILED: Missing encrypted response');

        const decrypted = decryptBase64AesCbc(encryptedResponse, {
            key: this.config.init.secret,
            iv: this.config.init.iv,
            keyEncoding: this.config.init.keyEncoding,
            ivEncoding: this.config.init.ivEncoding,
            keyBits: this.config.init.keyBits
        });
        const parsed = ExternalAuthService.safeJsonParse(decrypted);
        const rawAccessToken = parsed?.accessToken || parsed?.data?.accessToken || parsed?.value?.accessToken;
        const accessToken = normalizeServiceAccessToken(rawAccessToken);
        const refreshToken = parsed?.refreshToken || parsed?.data?.refreshToken || parsed?.value?.refreshToken || null;
        if (!parsed || parsed.responseCode !== '000' || !accessToken) {
            throw new Error('AD_SERVICE_AUTH_FAILED: Invalid login response');
        }

        const response = {
            accessToken,
            refreshToken
        };
        logger.info({ durationMs: Date.now() - startedAt }, 'External auth service login succeeded');
        return response;
    }

    async verifyOneToken({ accessToken, email, token }) {
        const startedAt = Date.now();
        const payload = JSON.stringify({
            token: String(token || '').trim(),
            userName: String(email || '').trim().toLowerCase()
        });
        const encrypted = encryptHexAesCbc(payload, {
            key: this.config.verify.secret,
            iv: this.config.verify.iv,
            keyEncoding: this.config.verify.keyEncoding,
            ivEncoding: this.config.verify.ivEncoding,
            keyBits: this.config.verify.keyBits
        });

        const verifyPath = resolveVerifyTokenPath();
        const bearerToken = normalizeServiceAccessToken(accessToken);
        const xApiKey = this.config.xApiKey;
        if (!xApiKey) {
            throw new Error('AD_CRYPTO_CONFIG_INVALID: EXTERNAL_AUTH_X_API_KEY is missing or empty');
        }

        const verifyCrypto = {
            key: this.config.verify.secret,
            iv: this.config.verify.iv,
            keyEncoding: this.config.verify.keyEncoding,
            ivEncoding: this.config.verify.ivEncoding,
            keyBits: this.config.verify.keyBits
        };

        const { data } = await externalAuthPost(
            this.http,
            'VerifyToken',
            verifyPath,
            { data: encrypted },
            {
                headers: {
                    Authorization: `Bearer ${bearerToken}`,
                    XApiKey: xApiKey,
                    'X-Correlation-Id': ExternalAuthService.correlationId()
                }
            },
            this.config
        );

        const encryptedResponse = data?.data;
        if (!encryptedResponse) {
            throw new Error('AD_TOKEN_VERIFICATION_FAILED: Missing encrypted response');
        }

        let decrypted;
        try {
            decrypted = decryptHexAesCbc(encryptedResponse, verifyCrypto);
        } catch (decryptErr) {
            logger.warn(
                { err: decryptErr?.message, step: 'VerifyToken' },
                'VerifyToken response body could not be decrypted (wrong keys or non-encrypted error page)'
            );
            throw new Error('AD_VERIFY_RESPONSE_INVALID');
        }

        const parsed = ExternalAuthService.safeJsonParse(decrypted);
        if (!parsed || parsed.isSuccessful !== true) {
            const providerMsg = parsed?.message || parsed?.Message || 'Verification failed';
            throw new Error(`AD_TOKEN_VERIFICATION_FAILED:${providerMsg}`);
        }
        logger.info({ durationMs: Date.now() - startedAt }, 'External auth VerifyToken succeeded');
        return parsed;
    }

    async validateAdCredentials({ accessToken, email, password }) {
        const startedAt = Date.now();
        const payload = JSON.stringify({
            username: String(email || '').trim().toLowerCase(),
            password: String(password || '')
        });

        const encrypted = encryptBase64AesCbc(payload, {
            key: this.config.usage.secret,
            iv: this.config.usage.iv,
            keyEncoding: this.config.usage.keyEncoding,
            ivEncoding: this.config.usage.ivEncoding,
            keyBits: this.config.usage.keyBits
        });

        const bearerToken = normalizeServiceAccessToken(accessToken);

        const usageCrypto = {
            key: this.config.usage.secret,
            iv: this.config.usage.iv,
            keyEncoding: this.config.usage.keyEncoding,
            ivEncoding: this.config.usage.ivEncoding,
            keyBits: this.config.usage.keyBits
        };

        const { data } = await externalAuthPost(
            this.http,
            'AdLogin',
            '/api/AD/Login',
            { request: encrypted },
            {
                headers: {
                    Authorization: `Bearer ${bearerToken}`,
                    'X-Correlation-Id': ExternalAuthService.correlationId()
                }
            },
            this.config
        );

        const encryptedResponse = data?.response;
        if (!encryptedResponse) {
            throw new Error('AD_CREDENTIALS_INVALID: Missing encrypted response');
        }

        let decrypted;
        try {
            decrypted = decryptBase64AesCbc(encryptedResponse, usageCrypto);
        } catch (decryptErr) {
            logger.warn({ err: decryptErr?.message, step: 'AdLogin' }, 'AD Login response could not be decrypted');
            throw new Error('AD_ADLOGIN_RESPONSE_INVALID');
        }
        const parsed = ExternalAuthService.safeJsonParse(decrypted);

        const isSuccessful = parsed?.isSuccess === true && parsed?.value?.isSuccessful === true;
        if (!isSuccessful) {
            const providerMsg = parsed?.message
                || parsed?.responseDescription
                || parsed?.ResponseDescription
                || 'User validation failed';
            throw new Error(`AD_CREDENTIALS_INVALID:${providerMsg}`);
        }
        logger.info({ durationMs: Date.now() - startedAt }, 'External auth AD login succeeded');
        return parsed;
    }

    /**
     * Calls external `/api/AD/Login` without VerifyToken. Does not throw on HTTP error status — returns full payload for debugging.
     */
    async probeAdLoginRaw({ accessToken, email, password }) {
        const payload = JSON.stringify({
            username: String(email || '').trim().toLowerCase(),
            password: String(password || '')
        });

        const encrypted = encryptBase64AesCbc(payload, {
            key: this.config.usage.secret,
            iv: this.config.usage.iv,
            keyEncoding: this.config.usage.keyEncoding,
            ivEncoding: this.config.usage.ivEncoding,
            keyBits: this.config.usage.keyBits
        });

        const bearerToken = normalizeServiceAccessToken(accessToken);

        let axiosResponse;
        try {
            axiosResponse = await this.http.post(
                '/api/AD/Login',
                { request: encrypted },
                {
                    headers: {
                        Authorization: `Bearer ${bearerToken}`,
                        'X-Correlation-Id': ExternalAuthService.correlationId()
                    },
                    validateStatus: () => true
                }
            );
        } catch (err) {
            const isAxiosErr = typeof axios.isAxiosError === 'function'
                ? axios.isAxiosError(err)
                : Boolean(err?.isAxiosError);
            if (!isAxiosErr) throw err;
            const presentation = parseUpstreamBodyForClient(err.response?.data);
            return {
                phase: 'transport',
                transportError: true,
                axiosCode: err.code,
                axiosMessage: err.message,
                httpStatus: err.response?.status ?? null,
                rawResponseBody: err.response?.data ?? null,
                provider: presentation,
                reqUrl: `${String(this.http.defaults.baseURL || '').replace(/\/+$/, '')}/api/AD/Login`
            };
        }

        const httpStatus = axiosResponse.status;
        const data = axiosResponse.data;
        const encryptedResponse = data?.response;

        let decryptedString = null;
        let decryptedJson = null;
        let decryptError = null;

        if (encryptedResponse) {
            try {
                decryptedString = decryptBase64AesCbc(encryptedResponse, {
                    key: this.config.usage.secret,
                    iv: this.config.usage.iv,
                    keyEncoding: this.config.usage.keyEncoding,
                    ivEncoding: this.config.usage.ivEncoding,
                    keyBits: this.config.usage.keyBits
                });
                decryptedJson = ExternalAuthService.safeJsonParse(decryptedString);
            } catch (e) {
                decryptError = String(e?.message || e);
            }
        }

        const providerFromHttp = parseUpstreamBodyForClient(httpStatus >= 400 ? data : null);
        const providerFromDecrypted = decryptedJson && typeof decryptedJson === 'object'
            ? parseUpstreamBodyForClient(decryptedJson)
            : null;

        const adSuccess = decryptedJson?.isSuccess === true && decryptedJson?.value?.isSuccessful === true;

        return {
            phase: 'completed',
            transportError: false,
            httpStatus,
            rawResponseBody: data,
            decryptedString,
            decryptedJson,
            decryptError,
            adValidationSuccessful: Boolean(adSuccess),
            provider: providerFromDecrypted || providerFromHttp
        };
    }
}

module.exports = {
    ExternalAuthService,
    buildExternalAuthConfig,
    validateExternalAuthConfigIfEnabled,
    getExternalAuthConfigDiagnostics,
    normalizeExternalAuthCryptoEnvValue,
    resolveVerifyTokenPath,
    parseUpstreamBodyForClient,
    buildUpstreamPresentation
};
