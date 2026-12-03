const crypto = require('crypto');

const SUPPORTED_ENCODINGS = new Set(['utf8', 'hex', 'base64']);

function normalizeEncoding(value, fallback = 'utf8') {
    const normalized = String(value || fallback).trim().toLowerCase();
    if (!SUPPORTED_ENCODINGS.has(normalized)) {
        throw new Error(`Unsupported encoding: ${normalized}`);
    }
    return normalized;
}

function toBuffer(value, encoding, label) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${label} must be a non-empty string`);
    }

    const normalizedEncoding = normalizeEncoding(encoding);
    const trimmed = value.trim();
    const buffer = Buffer.from(trimmed, normalizedEncoding);
    if (!buffer.length) {
        throw new Error(`${label} resolved to an empty buffer`);
    }
    return buffer;
}

function validateKeyAndIv(keyBuffer, ivBuffer, keyBits) {
    const expectedKeyLength = keyBits / 8;
    if (keyBuffer.length !== expectedKeyLength) {
        throw new Error(`Invalid key length. Expected ${expectedKeyLength} bytes for AES-${keyBits}-CBC`);
    }
    if (ivBuffer.length !== 16) {
        throw new Error('Invalid IV length. Expected 16 bytes for AES-CBC');
    }
}

function parseKeyIv({ key, iv, keyEncoding, ivEncoding, keyBits }) {
    const keyBuffer = toBuffer(key, keyEncoding || 'utf8', 'Encryption key');
    const ivBuffer = toBuffer(iv, ivEncoding || 'utf8', 'Encryption IV');
    validateKeyAndIv(keyBuffer, ivBuffer, keyBits);
    return { keyBuffer, ivBuffer, keyBits };
}

function encryptCbc(plaintext, { keyBuffer, ivBuffer, keyBits }, outputEncoding) {
    if (typeof plaintext !== 'string') {
        throw new Error('Plaintext must be a string');
    }
    const cipher = crypto.createCipheriv(`aes-${keyBits}-cbc`, keyBuffer, ivBuffer);
    return Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]).toString(outputEncoding);
}

function decryptCbc(ciphertext, { keyBuffer, ivBuffer, keyBits }, inputEncoding) {
    if (typeof ciphertext !== 'string' || !ciphertext.trim()) {
        throw new Error('Ciphertext must be a non-empty string');
    }
    const decipher = crypto.createDecipheriv(`aes-${keyBits}-cbc`, keyBuffer, ivBuffer);
    const encrypted = Buffer.from(ciphertext.trim(), inputEncoding);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function encryptBase64AesCbc(plaintext, options) {
    return encryptCbc(plaintext, parseKeyIv(options), 'base64');
}

function encryptHexAesCbc(plaintext, options) {
    return encryptCbc(plaintext, parseKeyIv(options), 'hex');
}

function decryptBase64AesCbc(ciphertext, options) {
    return decryptCbc(ciphertext, parseKeyIv(options), 'base64');
}

function decryptHexAesCbc(ciphertext, options) {
    return decryptCbc(ciphertext, parseKeyIv(options), 'hex');
}

module.exports = {
    normalizeEncoding,
    parseKeyIv,
    encryptBase64AesCbc,
    encryptHexAesCbc,
    decryptBase64AesCbc,
    decryptHexAesCbc
};
