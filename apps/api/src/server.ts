import path from 'path';
import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { loadEnv } from './config/env';
import { swaggerSpec } from './config/swagger';
import { connectDB } from './config/database';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import destinationRoutes from './routes/destination.routes';
import hotelRoutes from './routes/hotel.routes';
import roomRoutes from './routes/room.routes';
import photographerRoutes from './routes/photographer.routes';
import photographyServiceRoutes from './routes/photographyService.routes';
import portfolioRoutes from './routes/portfolio.routes';
import vehicleRoutes from './routes/vehicle.routes';
import vehicleProviderRoutes from './routes/vehicleProvider.routes';
import bookingRoutes from './routes/booking.routes';
import paymentRoutes from './routes/payment.routes';
import gatewayRoutes from './routes/gateway.routes';
import categoryRoutes from './routes/category.routes';
import locationRoutes from './routes/location.routes';
import uploadRoutes from './routes/upload.routes';
import chatRoutes from './routes/chat.routes';
import notificationRoutes from './routes/notification.routes';

// Load .env before reading any env var (PORT, CORS origins, ...).
loadEnv();

const app: Express = express();
const PORT = Number(process.env.PORT) || 5051;

// Connect to MongoDB when running the server directly.
if (process.env.NODE_ENV !== 'test') {
  connectDB();
}

// Security middleware
app.use(helmet());

// CORS configuration (supports web + admin apps and multiple origins)
const defaultOrigins = ['http://localhost:3000', 'http://localhost:3001'];
const configuredOrigins = [
  process.env.FRONTEND_URL,
  process.env.ADMIN_URL,
  ...(process.env.CORS_ORIGINS?.split(',') ?? []),
]
  .map((origin) => origin?.trim())
  .filter((origin): origin is string => Boolean(origin));

// Always include local dev defaults so adding FRONTEND_URL doesn't accidentally block the admin app.
const allowedOrigins = new Set(
  configuredOrigins.length > 0 ? [...defaultOrigins, ...configuredOrigins] : defaultOrigins,
);

/**
 * Built here, but registered *after* the gateway callbacks further down.
 *
 * The hosted checkout returns the customer by navigating their browser to our
 * return URL, and a cross-site navigation sends `Origin: null` (or the
 * gateway's own origin). Neither is in `allowedOrigins`, so treating those
 * routes as xhr-reachable answers a real payment with a JSON CORS error instead
 * of the redirect that completes the purchase. CORS only ever protects
 * script-driven reads, and these callbacks are server-to-server and carry no
 * browser credentials, so they are mounted outside this gate.
 *
 * `credentials` is deliberately not enabled: authentication is bearer-token
 * only, so reflecting an allowed origin for cookies would add ambient-authority
 * risk without serving any request we make.
 */
const corsMiddleware = cors({
  origin: (origin, callback) => {
    // Allow non-browser clients/tools with no Origin header (curl, server-to-server, health checks)
    if (!origin) return callback(null, true);
    if (allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error(`CORS: origin ${origin} is not allowed`));
  },
});

/** Body shape every middleware/controller error uses, so clients parse one format. */
const rateLimitBody = (message: string) => ({
  success: false,
  error: { message, code: 'RATE_LIMITED' },
});

// Gateway callbacks are called server-to-server by SSLCommerz rather than by a
// browsing user, so they carry their own looser budget in `gateway.routes`. A
// shared-NAT burst from real customers must not make the gateway retry forever.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitBody('Too many requests from this IP, please try again later.'),
});

// Brute-force guard for sign-in/sign-up. Failure-only counting keeps a busy
// shared network from locking out everyone behind it.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitBody('Too many failed attempts. Please try again in a few minutes.'),
});

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Gateway callbacks sit above the CORS gate and after body parsing, so the
// URL-encoded IPN body is parsed, but a browser navigating back from the
// hosted checkout is never rejected. They are mounted outside the general API
// limit because SSLCommerz calls them server-to-server and retries until it
// gets a 200; a shared-NAT burst from real customers must not make the gateway
// retry forever. `gateway.routes` applies its own limit.
app.use('/api/v1/payments', gatewayRoutes);

// CORS for every browser-facing API route below this line.
app.use(corsMiddleware);

// Static uploads (legacy/local fallback for previously uploaded images)
app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));

// Logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// General API limit. Browsing a page fans out into several calls, so this is
// generous; the credential endpoints above are much stricter. Gateway
// callbacks are mounted before this point and are therefore exempt.
app.use('/api/', limiter);

// Compression
app.use(compression());

// API routes
app.use('/api/v1/auth', authLimiter, authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/destinations', destinationRoutes);
app.use('/api/v1/hotels', hotelRoutes);
app.use('/api/v1/rooms', roomRoutes);
app.use('/api/v1/photographers', photographerRoutes);
app.use('/api/v1/photography-services', photographyServiceRoutes);
app.use('/api/v1/portfolio', portfolioRoutes);
app.use('/api/v1/vehicles', vehicleRoutes);
app.use('/api/v1/vehicle-providers', vehicleProviderRoutes);
app.use('/api/v1/bookings', bookingRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/categories', categoryRoutes);
app.use('/api/v1/locations', locationRoutes);
app.use('/api/v1/uploads', uploadRoutes);
app.use('/api/v1/chat', chatRoutes);
app.use('/api/v1/notifications', notificationRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Swagger documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Error handling
app.use(errorHandler);

// Start server when running directly.
// Note: pass no callback to app.listen() — Express calls it on 'error' too,
// which would print a bogus "Server running" message when the port is taken.
if (require.main === module) {
  const server = app.listen(PORT);

  server.on('listening', () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📝 Environment: ${process.env.NODE_ENV || 'development'}`);
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`❌ Port ${PORT} is already in use.`);
      console.error(
        '   Stop the process using it or set a different PORT in .env (e.g. PORT=5051).',
      );
    } else {
      console.error('❌ Failed to start server:', error);
    }
    process.exit(1);
  });
}

export default app;
