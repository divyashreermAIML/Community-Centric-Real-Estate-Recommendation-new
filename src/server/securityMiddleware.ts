/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Request, Response, NextFunction } from 'express';
import type { CookieOptions } from 'express-session';
import { LEGACY_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from './authMiddleware.ts';

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  message: string;
  keyPrefix: string;
}

export interface RateLimiterHandle {
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  close: () => void;
  reset: () => void;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_LIMIT_BUCKETS = 10_000;

export function createRateLimiter(options: RateLimitOptions): RateLimiterHandle {
  const buckets = new Map<string, RateLimitBucket>();

  const pruneExpired = (now: number) => {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  };

  const cleanupIntervalMs = Math.max(60_000, Math.min(options.windowMs, 5 * 60 * 1000));
  const timer = setInterval(() => {
    pruneExpired(Date.now());
  }, cleanupIntervalMs);
  timer.unref();

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${clientIp}`;

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        pruneExpired(now);
        if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey) buckets.delete(oldestKey);
        }
      }
      entry = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, options.maxRequests - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (entry.count > options.maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: options.message,
        retryAfterSeconds,
      });
      return;
    }

    next();
  };

  return {
    middleware,
    close: () => {
      clearInterval(timer);
      buckets.clear();
    },
    reset: () => {
      buckets.clear();
    },
  };
}

export function isHttpsRequest(req: Request): boolean {
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
    ?.split(',')[0]
    ?.trim()
    ?.toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

export function getSessionCookieSettings(req: Request): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'none' | 'lax';
  partitioned: boolean;
  path: string;
} {
  const isHttps = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
  };
}

export function applySessionCookieSettings(
  cookie: CookieOptions & { partitioned?: boolean },
  req: Request
): void {
  const settings = getSessionCookieSettings(req);
  cookie.httpOnly = settings.httpOnly;
  cookie.secure = settings.secure;
  cookie.sameSite = settings.sameSite;
  cookie.partitioned = settings.partitioned;
  cookie.path = settings.path;
}

function getRequestHost(req: Request): string {
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  return forwardedHost || req.headers.host?.trim() || '';
}

function getAllowedOriginsForRequest(req: Request): Set<string> {
  const allowed = new Set<string>();
  const proto = isHttpsRequest(req) ? 'https' : req.protocol || 'http';
  const reqHost = getRequestHost(req);
  const rawHost = req.headers.host?.trim();

  if (reqHost) {
    allowed.add(`${proto}://${reqHost}`);
  }
  if (rawHost && rawHost !== reqHost) {
    allowed.add(`${proto}://${rawHost}`);
  }

  const configuredUrls = [
    process.env.APP_URL,
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : []),
  ];

  for (const rawUrl of configuredUrls) {
    const trimmed = rawUrl?.trim();
    if (!trimmed) continue;
    try {
      allowed.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed env origin entries
    }
  }

  return allowed;
}

function hasSessionCookie(req: Request): boolean {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return false;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const name = pair.slice(0, eqIndex).trim();
    if (name === SESSION_COOKIE_NAME || name === LEGACY_SESSION_COOKIE_NAME) {
      return true;
    }
  }
  return false;
}

function extractRequestOrigin(req: Request): { origin: string | null; invalid: boolean } {
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin === 'string') {
    const trimmed = rawOrigin.trim();
    if (!trimmed || trimmed.toLowerCase() === 'null') {
      return { origin: null, invalid: true };
    }
    try {
      return { origin: new URL(trimmed).origin, invalid: false };
    } catch {
      return { origin: null, invalid: true };
    }
  }

  const rawReferer = req.headers.referer;
  if (typeof rawReferer === 'string' && rawReferer.trim()) {
    try {
      return { origin: new URL(rawReferer.trim()).origin, invalid: false };
    } catch {
      return { origin: null, invalid: true };
    }
  }

  return { origin: null, invalid: false };
}

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtectionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const secFetchSite = (req.headers['sec-fetch-site'] as string | undefined)
    ?.trim()
    ?.toLowerCase();
  if (secFetchSite === 'cross-site') {
    res.status(403).json({
      error: 'Forbidden: Cross-site state-changing request rejected.',
    });
    return;
  }

  const allowedOrigins = getAllowedOriginsForRequest(req);
  const { origin: reqOrigin, invalid: invalidOrigin } = extractRequestOrigin(req);

  if (invalidOrigin) {
    res.status(403).json({
      error: 'Forbidden: Invalid or opaque request origin.',
    });
    return;
  }

  if (reqOrigin && !allowedOrigins.has(reqOrigin)) {
    res.status(403).json({
      error: 'Forbidden: Request origin is not allowed for state-changing operations.',
    });
    return;
  }

  // Cookie-authenticated state-changing requests MUST include a validated Origin/Referer
  // or an explicit custom request header (X-Requested-With) that cross-site HTML forms cannot forge.
  if (hasSessionCookie(req) && !reqOrigin) {
    const requestedWith = (req.headers['x-requested-with'] as string | undefined)?.trim();
    if (!requestedWith) {
      res.status(403).json({
        error: 'Forbidden: Origin header required for cookie-authenticated requests.',
      });
      return;
    }
  }

  next();
}
