const { ExternalAuthService } = require('./ExternalAuthService');
const {
    normalizeServiceAccessToken,
    shouldRetryServiceAuth
} = require('../utils/serviceAccessToken');

class ExternalAuthTokenStore {
    constructor(service = new ExternalAuthService()) {
        this.service = service;
        this.cached = null;
    }

    getCachedAccessToken() {
        if (!this.cached) return null;
        if (Date.now() >= this.cached.expiresAtMs) {
            this.cached = null;
            return null;
        }
        return this.cached.accessToken;
    }

    async loginAndCache() {
        const tokenResponse = await this.service.serviceLogin();
        const accessToken = normalizeServiceAccessToken(tokenResponse.accessToken);
        if (!accessToken) {
            throw new Error('AD_SERVICE_AUTH_FAILED: Empty access token from service login');
        }

        const ttlMs = Number(process.env.EXTERNAL_AUTH_TOKEN_TTL_MS || 8 * 60 * 1000);
        this.cached = {
            accessToken,
            refreshToken: tokenResponse.refreshToken || null,
            expiresAtMs: Date.now() + ttlMs
        };
        return this.cached.accessToken;
    }

    async getValidServiceAccessToken() {
        const cachedAccessToken = this.getCachedAccessToken();
        if (cachedAccessToken) return cachedAccessToken;
        return this.loginAndCache();
    }

    /**
     * Runs callback with a service access token. Always performs UserProfileLogin first
     * so upstream calls use a newly issued token (not a stale cache from an earlier request).
     * Retries once with a fresh login when upstream indicates auth/token failure.
     */
    async withAutoRelogin(callback) {
        let accessToken = await this.loginAndCache();

        try {
            return await callback(accessToken);
        } catch (error) {
            if (!shouldRetryServiceAuth(error)) {
                throw error;
            }
        }

        accessToken = await this.loginAndCache();
        return callback(accessToken);
    }
}

module.exports = {
    ExternalAuthTokenStore
};
