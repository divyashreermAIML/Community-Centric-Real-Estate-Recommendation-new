/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Request, Response, NextFunction } from 'express';
import type { UserProfile, UserRole } from '../types/auth.ts';
import {
  findUserById,
  toPublicUserProfile,
  verifySessionToken,
} from './authStore.ts';

export const SESSION_COOKIE_NAME = 'creds.sid';
export const LEGACY_SESSION_COOKIE_NAME = 'creds_session';

export interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
  authSessionId?: string;
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const key = pair.slice(0, eqIndex).trim();
    const val = pair.slice(eqIndex + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[LEGACY_SESSION_COOKIE_NAME] || null;
}

async function verifyServerSessionExists(
  req: Request,
  sid: string,
  expectedUserId: string
): Promise<boolean> {
  if (!req.sessionStore) return true;
  return new Promise<boolean>((resolve) => {
    req.sessionStore.get(sid, (err, sess) => {
      if (err || !sess) {
        resolve(false);
        return;
      }
      resolve(sess.userId === expectedUserId);
    });
  });
}

export async function attachSessionUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Primary path: server-side express-session store (HTTP-only signed cookie)
    if (req.session?.userId) {
      const record = await findUserById(req.session.userId);
      if (record) {
        req.authUser = toPublicUserProfile(record);
        req.authSessionId = req.sessionID;
        next();
        return;
      }
    }

    // 2. Fallback path: signed short-lived Bearer token (for strict iframe clients without cookies)
    const token = extractTokenFromRequest(req);
    if (!token) {
      next();
      return;
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      next();
      return;
    }

    // Validate token's bound session ID against the server-side session store
    if (payload.sid) {
      const sessionValid = await verifyServerSessionExists(req, payload.sid, payload.sub);
      if (!sessionValid) {
        next();
        return;
      }
    }

    const record = await findUserById(payload.sub);
    if (record) {
      req.authUser = toPublicUserProfile(record);
      req.authSessionId = payload.sid;
    }
    next();
  } catch (err) {
    console.error('Session verification error:', err);
    next();
  }
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }

    next();
  };
}
