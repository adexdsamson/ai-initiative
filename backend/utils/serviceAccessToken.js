function normalizeServiceAccessToken(token) {
    if (!token) return '';
    return String(token).trim().replace(/^Bearer\s+/i, '');
}

function shouldRetryServiceAuth(error) {
    const message = String(error?.message || '');
    if (/(401|unauthorized|invalid access token|expired access token)/i.test(message)) {
        return true;
    }
    if (message !== 'AD_UPSTREAM_HTTP') return false;

    const status = Number(error.httpStatus);
    if (status === 401 || status === 403) return true;

    const summary = String(error.summary || '');
    return /(invalid token|unauthorized|expired)/i.test(summary);
}

module.exports = {
    normalizeServiceAccessToken,
    shouldRetryServiceAuth
};
