import express from 'express';
import { HttpError, login, logout, register, sessionUser } from '../services/authService.js';

export const authRouter = express.Router();
const cookieName =
  process.env.NODE_ENV === 'production' ? '__Host-dbverse_session' : 'dbverse_session';
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
};

export function readSession(request: express.Request): string | undefined {
  for (const item of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = item.trim().split('=', 2);
    if (name === cookieName) return value;
  }
}

export const route =
  (
    handler: (request: express.Request, response: express.Response) => Promise<unknown>
  ): express.RequestHandler =>
  (request, response, next) => {
    handler(request, response).catch(next);
  };

// Bounded in-memory limits for a single API process. Never trust arbitrary forwarded IP headers.
const attempts = new Map<string, { count: number; expires: number }>();
const limitAttempts: express.RequestHandler = (request, response, next) => {
  const now = Date.now();
  for (const [key, value] of attempts) if (value.expires <= now) attempts.delete(key);
  const key = request.ip ?? 'unknown';
  if (!attempts.has(key) && attempts.size >= 2000) {
    response.status(429).json({ error: 'Try again later.' });
    return;
  }
  const entry = attempts.get(key) ?? { count: 0, expires: now + 15 * 60 * 1000 };
  if (++entry.count > 20) {
    response.status(429).json({ error: 'Too many authentication attempts. Try again later.' });
    return;
  }
  attempts.set(key, entry);
  next();
};

function body(request: express.Request): Record<string, unknown> {
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body))
    throw new HttpError(400, 'Invalid request.');
  return request.body;
}
authRouter.post(
  '/register',
  limitAttempts,
  route(async (request, response) => {
    const result = await register(body(request));
    response.cookie(cookieName, result.token, { ...cookieOptions, maxAge: result.maxAge });
    response.status(201).json({ user: result.user });
  })
);
authRouter.post(
  '/login',
  limitAttempts,
  route(async (request, response) => {
    const result = await login(body(request));
    response.cookie(cookieName, result.token, { ...cookieOptions, maxAge: result.maxAge });
    response.json({ user: result.user });
  })
);
authRouter.get(
  '/me',
  route(async (request, response) => {
    response.json({ user: await sessionUser(readSession(request)) });
  })
);
authRouter.post(
  '/logout',
  route(async (request, response) => {
    await logout(readSession(request));
    response.clearCookie(cookieName, cookieOptions).json({ ok: true });
  })
);
