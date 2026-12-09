import express from 'express';
import { fileURLToPath } from 'node:url';
import { authRouter } from './routes/authRoutes.js';
import { apiRouter } from './routes/apiRoutes.js';
import { HttpError } from './services/authService.js';

export const app = express();
const production = process.env.NODE_ENV === 'production';
const origin = process.env.APP_ORIGIN;
if (
  production &&
  (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin)
) {
  throw new Error('Production requires APP_ORIGIN set to the exact HTTPS origin.');
}
if (production && (!process.env.METADATA_URL || !process.env.DEMO_URL)) {
  throw new Error('Production requires explicit METADATA_URL and DEMO_URL.');
}
const allowedOrigins = new Set(
  production
    ? [origin]
    : [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4000',
        'http://127.0.0.1:4000',
      ]
);
app.disable('x-powered-by');
// Enable only behind a trusted reverse proxy on this same host.
if (production && process.env.TRUST_LOOPBACK_PROXY === 'true') app.set('trust proxy', 'loopback');
app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (production)
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
  next();
});
app.use(
  '/api',
  (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    const requestOrigin = request.headers.origin;
    if (
      (requestOrigin && !allowedOrigins.has(requestOrigin)) ||
      request.headers['sec-fetch-site'] === 'cross-site'
    ) {
      response.status(403).json({ error: 'Request origin not allowed.' });
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method) && !request.is('application/json')) {
      response.status(415).json({ error: 'Use application/json.' });
      return;
    }
    next();
  },
  express.json({ limit: '32kb' })
);
app.get('/api/status', (_request, response) => {
  response.json({ ok: true });
});
app.use('/api/auth', authRouter);
app.use('/api', apiRouter);
app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API endpoint not found.' });
});
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
app.use(express.static(webDist));
app.get('*', (_request, response) => {
  response.sendFile('index.html', { root: webDist });
});

const handleError: express.ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  // Preserve domain validation messages; never emit connection credentials or database internals in production.
  if (error.code || error.type) {
    console.error('Request failed:', error.code ?? error.type);
    response
      .status(error.status === 413 ? 413 : 400)
      .json({ error: production ? 'Database or request operation rejected.' : error.message });
    return;
  }
  response.status(400).json({ error: error instanceof Error ? error.message : 'Request failed.' });
};
app.use(handleError);
