// Load base .env file first
require('dotenv').config();

// Load environment-specific .env file if it exists
const env = process.env.NODE_ENV || 'development';
require('dotenv').config({ path: `.env.${env}` });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { logger } = require('./lib/logger');
const { requestLogger } = require('./middleware/requestLogger');
const { apiRateLimiter } = require('./middleware/rateLimit');
const { validateExternalAuthConfigIfEnabled } = require('./services/ExternalAuthService');
const { validateAdLoginCryptoConfigIfRequired } = require('./utils/adLoginPayloadCrypto');
const { validateJwtSecret } = require('./utils/authSession');

const app = express();
const PORT = process.env.PORT || 8080;

// Do not advertise the Express stack to clients.
app.disable('x-powered-by');

try {
    validateJwtSecret();
    validateExternalAuthConfigIfEnabled();
    // Only enforce the AD login RSA key when encrypted payloads are required, so the
    // backend keeps working as-is until AD_LOGIN_REQUIRE_ENCRYPTED_PAYLOAD=true.
    validateAdLoginCryptoConfigIfRequired();
} catch (error) {
    logger.fatal({ err: error?.message || error }, 'Invalid security configuration');
    process.exit(1);
}

if (process.env.TRUST_PROXY === 'true' || process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Security headers
app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; form-action 'self'; frame-ancestors 'self'");
    next();
});

// Organization logos are served from MongoDB only. The uploads directory is not
// exposed over HTTP so stored files can never be browsed or fetched directly.
const organizationController = require('./controllers/organizationController');
app.get('/api/uploads/logos/:filename', organizationController.serveLogo);

// Middleware
const configuredOrigins = [
    ...(process.env.FRONTEND_URLS || '').split(','),
    process.env.FRONTEND_URL || ''
]
    .map(origin => origin.trim())
    .filter(Boolean);

const devDefaultOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:5173',
    'http://localhost:5174'
];

const allowedOrigins = new Set([
    ...configuredOrigins,
    ...(process.env.NODE_ENV === 'production' ? [] : devDefaultOrigins)
]);

app.use(cors({
    origin: (origin, callback) => {
        // Allow non-browser requests (no Origin header).
        if (!origin) return callback(null, true);

        if (process.env.NODE_ENV === 'production') {
            if (allowedOrigins.size === 0) {
                return callback(new Error('Not allowed by CORS'));
            }
            if (allowedOrigins.has(origin)) {
                return callback(null, true);
            }
            return callback(new Error('Not allowed by CORS'));
        }

        if (allowedOrigins.has(origin)) {
            return callback(null, true);
        }

        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Organization-Id']
}));
app.use(express.json({ limit: '1mb' }));
app.use(requestLogger);
app.use('/api', apiRateLimiter);

// Database Connection
mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        logger.info('Connected to MongoDB (Approver DB)');
        const { startSlaSchedulerWhenReady } = require('./services/slaScheduler');
        startSlaSchedulerWhenReady().catch((err) => {
            logger.error({ err }, 'SLA scheduler failed to start');
        });
    })
    .catch(err => logger.error({ err }, 'MongoDB connection error'));

// Routes
const apiRoutes = require('./routes/api');
app.use('/api', apiRoutes);

// Health check endpoint — keep the response minimal for unauthenticated callers.
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString()
    });
});

// API-only backend (frontend is deployed separately)
app.get('/', (req, res) => {
    res.json({ status: 'ok' });
});

// Start Server
app.listen(PORT, () => {
    logger.info({ port: PORT, env: process.env.NODE_ENV || 'development' }, 'Server running');
});

process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    // Let logs flush before exiting (best-effort).
    setTimeout(() => process.exit(1), 500);
});

['SIGTERM', 'SIGINT'].forEach((signal) => {
    process.on(signal, () => {
        logger.info({ signal }, 'Received shutdown signal');
        const { stopSlaScheduler } = require('./services/slaScheduler');
        stopSlaScheduler()
            .catch(() => {})
            .finally(() => process.exit(0));
    });
});
