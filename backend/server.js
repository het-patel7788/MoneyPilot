const dotenv = require('dotenv');
dotenv.config();

const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { clerkMiddleware } = require('@clerk/express');
const { connectDB, ensureDB } = require('./config/db');
const uploadRoutes = require('./routes/uploadRoutes');

// ==========================================
// 0. STARTUP ENVIRONMENT VALIDATION
// ==========================================

const CRITICAL_ENV_VARS = ['MONGO_URI', 'CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY'];
const OPTIONAL_UPLOAD_ENV_VARS = ['CLOUD_NAME', 'CLOUD_API_KEY', 'CLOUD_API_SECRET'];

const missingCriticalEnv = CRITICAL_ENV_VARS.filter((key) => !process.env[key]);
const missingUploadEnv = OPTIONAL_UPLOAD_ENV_VARS.filter((key) => !process.env[key]);

if (missingUploadEnv.length > 0) {
  console.warn(`⚠️ Missing Cloudinary env var(s): ${missingUploadEnv.join(', ')}. Receipt uploads will fail.`);
}

if (missingCriticalEnv.length > 0) {
  console.error(`🔥 Missing required env var(s): ${missingCriticalEnv.join(', ')}`);
  if (require.main === module) {
    process.exit(1);
  }
}

const app = express();

// Hide Express fingerprint and trust first proxy (Vercel/Render/Railway)
app.disable('x-powered-by');
app.set('trust proxy', 1);

// ==========================================
// 1. MIDDLEWARE
// ==========================================

// Lightweight security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL
        .split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : [])
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g., health checks, curl, server-to-server)
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error('Not allowed by CORS');
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

// Limit JSON Body Size to 1MB (Receipts upload directly to Cloudinary)
app.use(express.json({ limit: '1mb' }));

// Attach Clerk auth state to every request
app.use(clerkMiddleware());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests from this IP, please try again after 15 minutes' }
});

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many upload requests. Please try again shortly.' }
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many reset attempts. Please try again later.' }
});

// ==========================================
// 2. ROUTE MIDDLEWARE
// ==========================================

// Root status route
app.get('/', (req, res) => {
  return res.status(200).json({ success: true, service: 'MoneyPilot API', status: 'ok' });
});

// Health check (Not rate-limited so uptime checks stay reliable)
app.get('/api/health', async (req, res) => {
  try {
    await connectDB();
    return res.status(200).json({ success: true, status: 'ok', db: 'connected' });
  } catch {
    return res.status(503).json({ success: false, status: 'error', db: 'disconnected' });
  }
});

app.use('/api', limiter);
app.use('/api/preferences/currency/reset', resetLimiter);
app.use('/api/transaction', ensureDB, require('./routes/transaction'));
app.use('/api/stats', ensureDB, require('./routes/stats'));
app.use('/api/wallets', ensureDB, require('./routes/wallet'));
app.use('/api/preferences', ensureDB, require('./routes/preference'));
app.use('/api/upload', uploadLimiter, uploadRoutes);

// Catch-all JSON 404 for unknown API endpoints
app.use('/api', (req, res) => {
  return res.status(404).json({
    success: false,
    error: `API route not found: ${req.method} ${req.originalUrl}`
  });
});

// Global JSON error handler (handles CORS and malformed JSON cleanly)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.statusCode || err.status || 500;
  if (status >= 500) {
    console.error('Unhandled server error:', err);
  }
  return res.status(status).json({
    success: false,
    error: status < 500 ? err.message : 'Server Error'
  });
});

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB()
    .then(() => {
      app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
    })
    .catch(() => {
      console.error('🔥 Could not connect to MongoDB after 5 attempts. Exiting.');
      process.exit(1);
    });
}

module.exports = app;