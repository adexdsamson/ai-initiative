const crypto = require('crypto');

/**
 * Hybrid encryption for the AD login request/response transport (browser <-> backend).
 *
 * - The browser generates a one-time AES-256-GCM session key, encrypts the login
 *   payload with it, and encrypts (wraps) that session key with the backend's RSA
 *   public key (RSA-OAEP, SHA-256).
 * - The backend unwraps the session key with its RSA private key, decrypts the
 *   payload, and reuses the SAME session key to AES-256-GCM encrypt the response.
 *
 * Only the RSA public key is ever exposed to the browser; the private key and the
 * EXTERNAL_AUTH_* provider keys never leave the backend.
 *
 * Wire format (both directions use base64):
 *   request : { encrypted: true, key: <RSA-OAEP wrapped AES key>, iv, payload }
 *   response: { encrypted: true, iv, payload }
 * `payload` is the AES-GCM ciphertext with the 16-byte auth tag appended, matching
 * the Web Crypto `SubtleCrypto` convention so both runtimes interoperate.
 */

const RSA_OAEP_HASH = 'sha256';
const AES_ALGO = 'aes-256-gcm';
const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

const REQUIRE_ENCRYPTED_ENV = 'AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD';
const PRIVATE_KEY_ENV = 'AD_LOGIN_RSA_PRIVATE_KEY';

/**
 * Accepts a PEM (optionally with literal `\n` escapes) or a base64-encoded PEM and
 * returns a usable PEM string. Surrounding quotes are stripped.
 */
function normalizePem(raw) {
    let value = String(raw || '').trim();
    if (!value) return '';
    value = value.replace(/^['"]|['"]$/g, '').trim();
    if (value.includes('-----BEGIN')) {
        return value.replace(/\\n/g, '\n');
    }
    try {
        const decoded = Buffer.from(value.replace(/\s+/g, ''), 'base64').toString('utf8');
        if (decoded.includes('-----BEGIN')) {
            return decoded.trim();
        }
    } catch (_) {
        /* fall through */
    }
    return value;
}

function getPrivateKeyPem() {
    const pem = normalizePem(process.env[PRIVATE_KEY_ENV]);
    if (!pem) {
        throw new Error(`AD_LOGIN_CRYPTO_CONFIG_INVALID: ${PRIVATE_KEY_ENV} is not set`);
    }
    return pem;
}

function isAdLoginEncryptionRequired() {
    return String(process.env[REQUIRE_ENCRYPTED_ENV] || '').trim().toLowerCase() === 'true';
}

/** Shape check for an encrypted request body coming from the browser. */
function isEncryptedRequestBody(body) {
    return Boolean(
        body
        && typeof body === 'object'
        && body.encrypted === true
        && typeof body.key === 'string' && body.key.trim()
        && typeof body.iv === 'string' && body.iv.trim()
        && typeof body.payload === 'string' && body.payload.trim()
    );
}

function unwrapSessionKey(privateKeyPem, wrappedKeyB64) {
    const privateKey = crypto.createPrivateKey({ key: privateKeyPem });
    return crypto.privateDecrypt(
        {
            key: privateKey,
            padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: RSA_OAEP_HASH
        },
        Buffer.from(wrappedKeyB64, 'base64')
    );
}

/**
 * Decrypts an encrypted AD login request body.
 * @returns {{ data: object, sessionKey: Buffer }}
 * @throws Error with a message prefixed by one of:
 *   AD_LOGIN_PAYLOAD_INVALID | AD_LOGIN_CRYPTO_CONFIG_INVALID | AD_LOGIN_PAYLOAD_DECRYPT_FAILED
 */
function decryptAdLoginRequest(body) {
    if (!isEncryptedRequestBody(body)) {
        throw new Error('AD_LOGIN_PAYLOAD_INVALID: encrypted request body is malformed');
    }

    // Config errors must surface distinctly from client payload errors.
    const privateKeyPem = getPrivateKeyPem();

    let sessionKey;
    try {
        sessionKey = unwrapSessionKey(privateKeyPem, body.key);
    } catch (error) {
        throw new Error(`AD_LOGIN_PAYLOAD_DECRYPT_FAILED: unable to unwrap session key (${error.message})`);
    }
    if (sessionKey.length !== AES_KEY_BYTES) {
        throw new Error('AD_LOGIN_PAYLOAD_DECRYPT_FAILED: invalid session key length');
    }

    const iv = Buffer.from(body.iv, 'base64');
    const combined = Buffer.from(body.payload, 'base64');
    if (iv.length !== GCM_IV_BYTES || combined.length <= GCM_TAG_BYTES) {
        throw new Error('AD_LOGIN_PAYLOAD_DECRYPT_FAILED: malformed ciphertext');
    }

    const authTag = combined.subarray(combined.length - GCM_TAG_BYTES);
    const ciphertext = combined.subarray(0, combined.length - GCM_TAG_BYTES);

    let plaintext;
    try {
        const decipher = crypto.createDecipheriv(AES_ALGO, sessionKey, iv);
        decipher.setAuthTag(authTag);
        plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch (error) {
        throw new Error(`AD_LOGIN_PAYLOAD_DECRYPT_FAILED: unable to decrypt payload (${error.message})`);
    }

    let data;
    try {
        data = JSON.parse(plaintext);
    } catch (_) {
        throw new Error('AD_LOGIN_PAYLOAD_DECRYPT_FAILED: payload is not valid JSON');
    }
    if (!data || typeof data !== 'object') {
        throw new Error('AD_LOGIN_PAYLOAD_DECRYPT_FAILED: payload is not an object');
    }

    return { data, sessionKey };
}

/**
 * Encrypts a response object with the session key from the matching request.
 * @returns {{ encrypted: true, iv: string, payload: string }}
 */
function encryptAdLoginResponse(sessionKey, responseObject) {
    if (!Buffer.isBuffer(sessionKey) || sessionKey.length !== AES_KEY_BYTES) {
        throw new Error('AD_LOGIN_RESPONSE_ENCRYPT_FAILED: invalid session key');
    }
    const iv = crypto.randomBytes(GCM_IV_BYTES);
    const cipher = crypto.createCipheriv(AES_ALGO, sessionKey, iv);
    const plaintext = Buffer.from(JSON.stringify(responseObject ?? {}), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const combined = Buffer.concat([ciphertext, authTag]);

    return {
        encrypted: true,
        iv: iv.toString('base64'),
        payload: combined.toString('base64')
    };
}

/** Parses the configured private key, throwing AD_LOGIN_CRYPTO_CONFIG_INVALID if unusable. */
function validateAdLoginCryptoConfig() {
    const pem = getPrivateKeyPem();
    try {
        crypto.createPrivateKey({ key: pem });
    } catch (error) {
        throw new Error(`AD_LOGIN_CRYPTO_CONFIG_INVALID: ${PRIVATE_KEY_ENV} could not be parsed (${error.message})`);
    }
}

/** Startup guard: validate crypto config only when encrypted payloads are required. */
function validateAdLoginCryptoConfigIfRequired() {
    if (!isAdLoginEncryptionRequired()) return null;
    validateAdLoginCryptoConfig();
    return true;
}

module.exports = {
    isAdLoginEncryptionRequired,
    isEncryptedRequestBody,
    decryptAdLoginRequest,
    encryptAdLoginResponse,
    validateAdLoginCryptoConfig,
    validateAdLoginCryptoConfigIfRequired
};
