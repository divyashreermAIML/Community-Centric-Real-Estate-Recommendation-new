/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type {
  UserProfile,
  UserRole,
  LoginPayload,
  RegisterPayload,
  UpdateProfilePayload,
  ChangePasswordPayload,
} from '../types/auth';

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  adminInviteConfigured: boolean;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  login: (payload: LoginPayload) => Promise<{ user?: UserProfile; error?: string }>;
  register: (payload: RegisterPayload) => Promise<{ user?: UserProfile; error?: string }>;
  logout: () => Promise<void>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<{ user?: UserProfile; error?: string }>;
  changePassword: (payload: ChangePasswordPayload) => Promise<{ success?: boolean; error?: string }>;
  refreshSession: () => Promise<void>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TAB_TOKEN_KEY = 'creds_tab_session_v1';
const DEFAULT_FALLBACK_TTL_MS = 2 * 60 * 60 * 1000;

interface StoredTabSession {
  token: string;
  exp: number;
}

function parseTokenExpiryMs(token: string, explicitExp?: number): number {
  if (typeof explicitExp === 'number' && Number.isFinite(explicitExp)) {
    return explicitExp;
  }
  try {
    const encoded = token.split('.')[0];
    if (encoded) {
      const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const decoded = JSON.parse(atob(padded)) as { exp?: number };
      if (typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)) {
        return decoded.exp;
      }
    }
  } catch {
    // Ignore malformed base64 payload; fall back to conservative short TTL
  }
  return Date.now() + DEFAULT_FALLBACK_TTL_MS;
}

function readValidSessionStorageToken(): StoredTabSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_TOKEN_KEY);
    if (!raw) return null;

    let parsed: Partial<StoredTabSession> | null = null;
    if (raw.startsWith('{')) {
      parsed = JSON.parse(raw) as Partial<StoredTabSession>;
    } else {
      // Legacy plain token string: extract exp and re-validate
      parsed = { token: raw, exp: parseTokenExpiryMs(raw) };
    }

    if (
      !parsed?.token ||
      typeof parsed.token !== 'string' ||
      typeof parsed.exp !== 'number' ||
      Date.now() >= parsed.exp
    ) {
      window.sessionStorage.removeItem(TAB_TOKEN_KEY);
      return null;
    }

    return { token: parsed.token, exp: parsed.exp };
  } catch {
    try {
      window.sessionStorage.removeItem(TAB_TOKEN_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [adminInviteConfigured, setAdminInviteConfigured] = useState<boolean>(false);

  // Short-lived tab-scoped sessionStorage fallback token for strict iframe contexts
  // where third-party cookies may be blocked. HTTP-only cookies are still preferred via
  // credentials: 'include'. Never stores passwords or server secrets; cleared on expiry/logout.
  const memorySessionRef = useRef<StoredTabSession | null>(readValidSessionStorageToken());

  const persistTabToken = useCallback((token: string | null, explicitExp?: number) => {
    if (!token) {
      memorySessionRef.current = null;
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(TAB_TOKEN_KEY);
        }
      } catch {
        // Ignore storage access errors
      }
      return;
    }

    const exp = parseTokenExpiryMs(token, explicitExp);
    if (Date.now() >= exp) {
      memorySessionRef.current = null;
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(TAB_TOKEN_KEY);
        }
      } catch {
        // Ignore storage access errors
      }
      return;
    }

    const record: StoredTabSession = { token, exp };
    memorySessionRef.current = record;
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(TAB_TOKEN_KEY, JSON.stringify(record));
      }
    } catch {
      // Ignore storage access errors; memorySessionRef remains active for this view
    }
  }, []);

  const getActiveValidToken = useCallback((): string | null => {
    const stored = readValidSessionStorageToken();
    const candidate = stored || memorySessionRef.current;
    if (!candidate) return null;
    if (Date.now() >= candidate.exp) {
      persistTabToken(null);
      return null;
    }
    memorySessionRef.current = candidate;
    return candidate.token;
  }, [persistTabToken]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
        headers.set('Content-Type', 'application/json');
      }
      if (!headers.has('X-Requested-With')) {
        headers.set('X-Requested-With', 'XMLHttpRequest');
      }
      const activeToken = getActiveValidToken();
      if (activeToken && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${activeToken}`);
      }

      return fetch(url, {
        ...init,
        headers,
        credentials: 'include',
      });
    },
    [getActiveValidToken]
  );

  const refreshSession = useCallback(async () => {
    try {
      const [meRes, cfgRes] = await Promise.all([
        authFetch('/api/auth/me'),
        fetch('/api/auth/config', { credentials: 'include' }),
      ]);

      if (meRes.ok) {
        const data = await meRes.json();
        setUser(data.user || null);
        if (!data.user) {
          persistTabToken(null);
        } else if (data.sessionToken) {
          persistTabToken(data.sessionToken, data.sessionExpiresAt);
        }
      } else {
        persistTabToken(null);
        setUser(null);
      }

      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        setAdminInviteConfigured(Boolean(cfg.adminInviteConfigured));
      }
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, [authFetch, persistTabToken]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (payload: LoginPayload) => {
    try {
      const res = await authFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Failed to sign in.' };
      }
      if (data.sessionToken) {
        persistTabToken(data.sessionToken, data.sessionExpiresAt);
      }
      setUser(data.user);
      return { user: data.user as UserProfile };
    } catch {
      return { error: 'Network error while signing in. Please try again.' };
    }
  };

  const register = async (payload: RegisterPayload) => {
    try {
      const res = await authFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Failed to create account.' };
      }
      if (data.sessionToken) {
        persistTabToken(data.sessionToken, data.sessionExpiresAt);
      }
      setUser(data.user);
      return { user: data.user as UserProfile };
    } catch {
      return { error: 'Network error during registration. Please try again.' };
    }
  };

  const logout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network failure on logout cleanup
    } finally {
      persistTabToken(null);
      setUser(null);
    }
  };

  const updateProfile = async (payload: UpdateProfilePayload) => {
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Failed to update profile.' };
      }
      setUser(data.user);
      return { user: data.user as UserProfile };
    } catch {
      return { error: 'Network error while updating profile.' };
    }
  };

  const changePassword = async (payload: ChangePasswordPayload) => {
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Failed to change password.' };
      }
      return { success: true };
    } catch {
      return { error: 'Network error while changing password.' };
    }
  };

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        adminInviteConfigured,
        authFetch,
        login,
        register,
        logout,
        updateProfile,
        changePassword,
        refreshSession,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
