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
  SeekerOnboardingPreferences,
} from '../types/auth';
import type { RecommendationPreferences } from '../types/property';

const GUEST_ONBOARDING_KEY = 'creds_guest_onboarding_v1';
const GUEST_SAVED_KEY = 'creds_guest_saved_ids_v1';

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  adminInviteConfigured: boolean;
  onboardingPreferences: SeekerOnboardingPreferences | null;
  recommendationPreferences: RecommendationPreferences | null;
  savedPropertyIds: string[];
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  login: (payload: LoginPayload) => Promise<{ user?: UserProfile; error?: string }>;
  register: (payload: RegisterPayload) => Promise<{ user?: UserProfile; error?: string }>;
  logout: () => Promise<void>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<{ user?: UserProfile; error?: string }>;
  changePassword: (payload: ChangePasswordPayload) => Promise<{ success?: boolean; error?: string }>;
  saveOnboardingPreferences: (
    payload: Partial<SeekerOnboardingPreferences>
  ) => Promise<{ onboardingPreferences?: SeekerOnboardingPreferences; error?: string }>;
  saveRecommendationPreferences: (
    payload: RecommendationPreferences
  ) => Promise<{ preferences?: RecommendationPreferences; error?: string }>;
  toggleSavedProperty: (propertyId: string) => Promise<{ savedPropertyIds: string[]; saved: boolean }>;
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

export const AuthProvider: React.FC<{
  children: React.ReactNode;
  initialUser?: UserProfile | null;
}> = ({ children, initialUser = null }) => {
  const [user, setUser] = useState<UserProfile | null>(initialUser);
  const [isLoading, setIsLoading] = useState<boolean>(!initialUser);
  const [adminInviteConfigured, setAdminInviteConfigured] = useState<boolean>(false);
  const [guestOnboarding, setGuestOnboarding] = useState<SeekerOnboardingPreferences | null>(() =>
    readLocalJson<SeekerOnboardingPreferences | null>(GUEST_ONBOARDING_KEY, null)
  );
  const [guestSavedIds, setGuestSavedIds] = useState<string[]>(() =>
    readLocalJson<string[]>(GUEST_SAVED_KEY, [])
  );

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

  const saveOnboardingPreferences = async (
    payload: Partial<SeekerOnboardingPreferences>
  ): Promise<{ onboardingPreferences?: SeekerOnboardingPreferences; error?: string }> => {
    const normalized: SeekerOnboardingPreferences = {
      completed: Boolean(payload.completed),
      skipped: Boolean(payload.skipped),
      selectedCategories: Array.isArray(payload.selectedCategories) ? payload.selectedCategories : [],
      selectedPurposes: Array.isArray(payload.selectedPurposes) ? payload.selectedPurposes : [],
      minBudget: Math.max(0, Number(payload.minBudget ?? 5000) || 0),
      maxBudget: Math.max(1000, Number(payload.maxBudget ?? 60000) || 60000),
      preferredLocalities: Array.isArray(payload.preferredLocalities) ? payload.preferredLocalities : [],
      preferredBhk: payload.preferredBhk || 'Any',
      preferredFurnishing: payload.preferredFurnishing || 'Any',
      preferredAmenities: Array.isArray(payload.preferredAmenities) ? payload.preferredAmenities : [],
      commutePreference: payload.commutePreference || 'Flexible',
      updatedAt: new Date().toISOString(),
    };

    if (!user) {
      setGuestOnboarding(normalized);
      try {
        window.localStorage.setItem(GUEST_ONBOARDING_KEY, JSON.stringify(normalized));
      } catch {
        // ignore storage errors
      }
      return { onboardingPreferences: normalized };
    }

    try {
      const res = await authFetch('/api/auth/onboarding', {
        method: 'PATCH',
        body: JSON.stringify(normalized),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Failed to save onboarding preferences.' };
      }
      if (data.user) {
        setUser(data.user as UserProfile);
      }
      return { onboardingPreferences: data.onboardingPreferences as SeekerOnboardingPreferences };
    } catch {
      return { error: 'Network error while saving onboarding preferences.' };
    }
  };

  const saveRecommendationPreferences = async (
    payload: RecommendationPreferences
  ): Promise<{ preferences?: RecommendationPreferences; error?: string }> => {
    if (!user) {
      return {
        error: 'Sign in required to save preferences to your user account.',
      };
    }

    try {
      const res = await authFetch('/api/auth/recommendation-preferences', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          error:
            (data && typeof data.error === 'string' && data.error) ||
            'Failed to save recommendation preferences to your account.',
        };
      }
      if (data.user) {
        setUser(data.user as UserProfile);
      } else if (data.recommendationPreferences) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                recommendationPreferences:
                  data.recommendationPreferences as RecommendationPreferences,
              }
            : prev
        );
      }
      return {
        preferences: (data.recommendationPreferences ||
          payload) as RecommendationPreferences,
      };
    } catch {
      return {
        error: 'Network error while saving recommendation preferences. Please try again.',
      };
    }
  };

  const toggleSavedProperty = async (
    propertyId: string
  ): Promise<{ savedPropertyIds: string[]; saved: boolean }> => {
    if (!user) {
      const exists = guestSavedIds.includes(propertyId);
      const nextIds = exists
        ? guestSavedIds.filter((id) => id !== propertyId)
        : [propertyId, ...guestSavedIds].slice(0, 100);
      setGuestSavedIds(nextIds);
      try {
        window.localStorage.setItem(GUEST_SAVED_KEY, JSON.stringify(nextIds));
      } catch {
        // ignore storage errors
      }
      return { savedPropertyIds: nextIds, saved: !exists };
    }

    try {
      const res = await authFetch('/api/saved-properties/toggle', {
        method: 'POST',
        body: JSON.stringify({ propertyId }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.savedPropertyIds)) {
        setUser((prev) => (prev ? { ...prev, savedPropertyIds: data.savedPropertyIds } : prev));
        return {
          savedPropertyIds: data.savedPropertyIds as string[],
          saved: Boolean(data.saved),
        };
      }
    } catch {
      // fallback to unchanged list
    }
    const fallbackIds = user.savedPropertyIds || [];
    return { savedPropertyIds: fallbackIds, saved: fallbackIds.includes(propertyId) };
  };

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const onboardingPreferences = user?.onboardingPreferences ?? guestOnboarding;
  const recommendationPreferences = user?.recommendationPreferences ?? null;
  const savedPropertyIds = user ? user.savedPropertyIds || [] : guestSavedIds;

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        adminInviteConfigured,
        onboardingPreferences,
        recommendationPreferences,
        savedPropertyIds,
        authFetch,
        login,
        register,
        logout,
        updateProfile,
        changePassword,
        saveOnboardingPreferences,
        saveRecommendationPreferences,
        toggleSavedProperty,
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
