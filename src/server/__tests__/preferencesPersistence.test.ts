/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';

process.env.CREDS_DISABLE_AUTOSTART = 'true';
if (!process.env.ADMIN_INVITE_CODE) {
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-PREFS-2026';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import {
  PreferencesPersistenceError,
  getAllPropertyViewCounts,
  getPreferencesStorageStatus,
  getUserPreferencesExtension,
  hydrateUserProfilesList,
  incrementPropertyViewCount,
  saveProviderAccountType,
  saveUserOnboardingPreferences,
  setPreferencesStoreClientOverride,
  toggleUserSavedProperty,
} from '../preferencesStore.ts';
import type { UserProfile } from '../../types/auth.ts';

interface MockPrefsDbState {
  userPreferences: Map<string, Record<string, any>>;
  userSavedProperties: Map<string, { user_id: string; property_id: string; created_at: string }>;
  propertyViewMetrics: Map<string, { property_id: string; view_count: number; last_viewed_at: string }>;
  failMessage: string | null;
  simulateAsyncDelayMs: number;
}

function createMockPrefsDbState(): MockPrefsDbState {
  return {
    userPreferences: new Map(),
    userSavedProperties: new Map(),
    propertyViewMetrics: new Map(),
    failMessage: null,
    simulateAsyncDelayMs: 5,
  };
}

function createMockSupabasePrefsClient(state: MockPrefsDbState) {
  const waitTick = async () => {
    if (state.simulateAsyncDelayMs > 0) {
      await new Promise((r) => setTimeout(r, state.simulateAsyncDelayMs));
    }
  };

  return {
    from(tableName: string) {
      const getTableRows = (): Record<string, any>[] => {
        if (tableName === 'user_preferences') {
          return Array.from(state.userPreferences.values()).map((r) => structuredClone(r));
        }
        if (tableName === 'user_saved_properties') {
          return Array.from(state.userSavedProperties.values()).map((r) => structuredClone(r));
        }
        if (tableName === 'property_view_metrics') {
          return Array.from(state.propertyViewMetrics.values()).map((r) => structuredClone(r));
        }
        throw new Error(`Unexpected mock table: ${tableName}`);
      };

      return {
        select(_cols?: string) {
          const eqFilters: Array<[string, any]> = [];
          const inFilters: Array<[string, any[]]> = [];
          let orderCol: string | null = null;
          let orderAsc = true;
          let limitCount: number | null = null;

          const executeSelect = async () => {
            await waitTick();
            if (state.failMessage) {
              return { data: null, error: { message: state.failMessage } };
            }
            let rows = getTableRows().filter(
              (row) =>
                eqFilters.every(([col, val]) => row[col] === val) &&
                inFilters.every(([col, vals]) => vals.includes(row[col]))
            );

            if (orderCol) {
              const col = orderCol;
              rows.sort((a, b) => {
                const av = a[col];
                const bv = b[col];
                if (typeof av === 'number' && typeof bv === 'number') {
                  return orderAsc ? av - bv : bv - av;
                }
                return orderAsc
                  ? String(av ?? '').localeCompare(String(bv ?? ''))
                  : String(bv ?? '').localeCompare(String(av ?? ''));
              });
            }
            if (limitCount !== null) {
              rows = rows.slice(0, limitCount);
            }
            return { data: rows, error: null };
          };

          const builder: any = {
            eq(col: string, val: any) {
              eqFilters.push([col, val]);
              return builder;
            },
            in(col: string, vals: any[]) {
              inFilters.push([col, vals]);
              return builder;
            },
            order(col: string, opts?: { ascending?: boolean }) {
              orderCol = col;
              orderAsc = opts?.ascending !== false;
              return builder;
            },
            limit(n: number) {
              limitCount = n;
              return builder;
            },
            async maybeSingle() {
              const res = await executeSelect();
              if (res.error) return { data: null, error: res.error };
              return { data: res.data?.[0] || null, error: null };
            },
            then(onFulfilled: any, onRejected: any) {
              return executeSelect().then(onFulfilled, onRejected);
            },
          };
          return builder;
        },

        async upsert(payload: Record<string, any>, _opts?: { onConflict?: string }) {
          await waitTick();
          if (state.failMessage) {
            return { data: null, error: { message: state.failMessage } };
          }

          if (tableName === 'user_preferences') {
            const existing = state.userPreferences.get(payload.user_id) || {
              user_id: payload.user_id,
              onboarding_preferences: null,
              provider_account_type: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            // PostgreSQL ON CONFLICT (user_id) DO UPDATE only mutates columns present in payload
            const merged = {
              ...existing,
              ...structuredClone(payload),
              updated_at: payload.updated_at || new Date().toISOString(),
            };
            state.userPreferences.set(payload.user_id, merged);
            return { data: [merged], error: null };
          }

          if (tableName === 'user_saved_properties') {
            const key = `${payload.user_id}::${payload.property_id}`;
            if (!state.userSavedProperties.has(key)) {
              state.userSavedProperties.set(key, {
                user_id: payload.user_id,
                property_id: payload.property_id,
                created_at: new Date(Date.now() + state.userSavedProperties.size).toISOString(),
              });
            }
            return { data: [state.userSavedProperties.get(key)], error: null };
          }

          return { data: null, error: { message: `Unsupported upsert table ${tableName}` } };
        },

        delete() {
          const eqFilters: Array<[string, any]> = [];
          const inFilters: Array<[string, any[]]> = [];

          const executeDelete = async () => {
            await waitTick();
            if (state.failMessage) {
              return { data: null, error: { message: state.failMessage } };
            }
            if (tableName === 'user_saved_properties') {
              for (const [k, row] of state.userSavedProperties.entries()) {
                const matchEq = eqFilters.every(([c, v]) => (row as any)[c] === v);
                const matchIn = inFilters.every(([c, vs]) => vs.includes((row as any)[c]));
                if (matchEq && matchIn) {
                  state.userSavedProperties.delete(k);
                }
              }
            }
            return { data: [], error: null };
          };

          const builder: any = {
            eq(col: string, val: any) {
              eqFilters.push([col, val]);
              return builder;
            },
            in(col: string, vals: any[]) {
              inFilters.push([col, vals]);
              return builder;
            },
            then(onFulfilled: any, onRejected: any) {
              return executeDelete().then(onFulfilled, onRejected);
            },
          };
          return builder;
        },
      };
    },

    async rpc(fnName: string, params: Record<string, any>) {
      await waitTick();
      if (state.failMessage) {
        return { data: null, error: { message: state.failMessage } };
      }
      if (fnName === 'increment_property_view_count') {
        const propId = String(params?.p_property_id || '');
        if (!/^[A-Za-z0-9_-]{3,80}$/.test(propId) || propId.startsWith('HIST-BLR-')) {
          return { data: 0, error: null };
        }
        const existing = state.propertyViewMetrics.get(propId);
        if (!existing && state.propertyViewMetrics.size >= 5000) {
          return { data: 0, error: null };
        }
        const nextCount = (existing?.view_count || 0) + 1;
        state.propertyViewMetrics.set(propId, {
          property_id: propId,
          view_count: nextCount,
          last_viewed_at: new Date().toISOString(),
        });
        return { data: nextCount, error: null };
      }
      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };
}

const FILES_TO_SNAPSHOT = [
  'users.json',
  'properties.json',
  'verification_logs.json',
  'enquiries.json',
  'feedback.json',
  'user_feedback.json',
  'sessions.json',
  'user_preferences.json',
];
const fileSnapshots = new Map<string, string | null>();

async function startTestAppInstance(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const { createApp } = await import('../../../server.ts');
  const app = await createApp({ skipFrontendMiddleware: true });
  const closeSessionStore = app.locals.closeSessionStore as (() => Promise<void>) | undefined;
  const server: http.Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed binding test HTTP server.');
  }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await closeSessionStore?.();
    },
  };
}

async function apiRequest(
  baseUrl: string,
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

before(() => {
  const dataDir = resolveWritableDataDir();
  if (dataDir) {
    for (const name of FILES_TO_SNAPSHOT) {
      const fullPath = path.join(dataDir, name);
      fileSnapshots.set(
        fullPath,
        fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null
      );
    }
  }
});

after(() => {
  setPreferencesStoreClientOverride(null);
  for (const [fullPath, original] of fileSnapshots.entries()) {
    if (original === null) {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } else {
      fs.writeFileSync(fullPath, original, 'utf8');
    }
  }
});

test('Preferences & Metrics Supabase Persistence Suite', async (t) => {
  const dbState = createMockPrefsDbState();
  const mockClient = createMockSupabasePrefsClient(dbState);
  const dataDir = resolveWritableDataDir();
  const localPrefsFile = dataDir ? path.join(dataDir, 'user_preferences.json') : null;

  let seekerAToken = '';
  let seekerAEmail = '';
  const seekerAPassword = 'StrongPassword#2026';
  let seekerBToken = '';
  let providerToken = '';
  let providerId = '';
  let adminToken = '';

  await t.test('1. Saving onboarding preferences persists directly to Supabase store', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    if (localPrefsFile && fs.existsSync(localPrefsFile)) {
      fs.unlinkSync(localPrefsFile);
    }

    const instanceA = await startTestAppInstance();
    try {
      const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      seekerAEmail = `prefs-seeker-a-${suffix}@example.com`;
      const regA = await apiRequest(instanceA.baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Seeker Alpha',
          email: seekerAEmail,
          password: seekerAPassword,
          role: 'user',
        },
      });
      assert.equal(regA.status, 201);
      seekerAToken = regA.data.sessionToken;

      const regB = await apiRequest(instanceA.baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Seeker Beta',
          email: `prefs-seeker-b-${suffix}@example.com`,
          password: seekerAPassword,
          role: 'user',
        },
      });
      assert.equal(regB.status, 201);
      seekerBToken = regB.data.sessionToken;

      const onboardingRes = await apiRequest(instanceA.baseUrl, '/api/auth/onboarding', {
        method: 'PATCH',
        token: seekerAToken,
        body: {
          completed: true,
          selectedPurposes: ['Rent'],
          selectedCategories: ['Student PG', 'Residential Apartments'],
          minBudget: 12000,
          maxBudget: 35000,
          preferredLocalities: ['Koramangala', 'HSR Layout'],
          preferredBhk: '2 BHK',
          preferredFurnishing: 'Semi-Furnished',
          preferredAmenities: ['High-Speed WiFi', 'Power Backup'],
          commutePreference: 'Metro Priority',
        },
      });
      assert.equal(onboardingRes.status, 200);
      assert.equal(onboardingRes.data.onboardingPreferences.completed, true);
      assert.deepEqual(onboardingRes.data.onboardingPreferences.preferredLocalities, [
        'Koramangala',
        'HSR Layout',
      ]);
      assert.equal(dbState.userPreferences.size, 1);
      assert.equal(localPrefsFile ? fs.existsSync(localPrefsFile) : false, false);
    } finally {
      await instanceA.close();
    }
  });

  await t.test('2. Retrieving onboarding preferences after a simulated container restart', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });
    if (localPrefsFile && fs.existsSync(localPrefsFile)) {
      fs.unlinkSync(localPrefsFile);
    }

    const instanceB = await startTestAppInstance();
    try {
      const meRes = await apiRequest(instanceB.baseUrl, '/api/auth/me', { token: seekerAToken });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.data.user.onboardingPreferences.completed, true);
      assert.equal(meRes.data.user.onboardingPreferences.maxBudget, 35000);
      assert.deepEqual(meRes.data.user.onboardingPreferences.preferredLocalities, [
        'Koramangala',
        'HSR Layout',
      ]);

      const loginRes = await apiRequest(instanceB.baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { email: seekerAEmail, password: seekerAPassword },
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.data.user.onboardingPreferences.preferredBhk, '2 BHK');
    } finally {
      await instanceB.close();
    }
  });

  await t.test('3. Saving and retrieving watchlists across instances', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const instanceA = await startTestAppInstance();
    try {
      const saveA1 = await apiRequest(instanceA.baseUrl, '/api/saved-properties/toggle', {
        method: 'POST',
        token: seekerAToken,
        body: { propertyId: 'PROP-BLR-001' },
      });
      assert.equal(saveA1.status, 200);
      assert.equal(saveA1.data.saved, true);
      assert.deepEqual(saveA1.data.savedPropertyIds, ['PROP-BLR-001']);

      const saveA2 = await apiRequest(instanceA.baseUrl, '/api/saved-properties/toggle', {
        method: 'POST',
        token: seekerAToken,
        body: { propertyId: 'GEN-BLR-9001' },
      });
      assert.equal(saveA2.status, 200);
      assert.equal(saveA2.data.savedPropertyIds.includes('GEN-BLR-9001'), true);
      assert.equal(saveA2.data.savedPropertyIds.includes('PROP-BLR-001'), true);

      const saveB = await apiRequest(instanceA.baseUrl, '/api/saved-properties/toggle', {
        method: 'POST',
        token: seekerBToken,
        body: { propertyId: 'PROP-BLR-005' },
      });
      assert.equal(saveB.status, 200);
      assert.deepEqual(saveB.data.savedPropertyIds, ['PROP-BLR-005']);
    } finally {
      await instanceA.close();
    }

    const instanceB = await startTestAppInstance();
    try {
      const meA = await apiRequest(instanceB.baseUrl, '/api/auth/me', { token: seekerAToken });
      assert.equal(meA.status, 200);
      assert.equal(meA.data.user.savedPropertyIds.includes('PROP-BLR-001'), true);
      assert.equal(meA.data.user.savedPropertyIds.includes('GEN-BLR-9001'), true);
    } finally {
      await instanceB.close();
    }
  });

  await t.test('4. User A cannot access User B watchlist or mutate owner settings as seeker', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const instanceB = await startTestAppInstance();
    try {
      const meA = await apiRequest(instanceB.baseUrl, '/api/auth/me', { token: seekerAToken });
      const meB = await apiRequest(instanceB.baseUrl, '/api/auth/me', { token: seekerBToken });
      assert.equal(meA.status, 200);
      assert.equal(meB.status, 200);

      assert.equal(meA.data.user.savedPropertyIds.includes('PROP-BLR-005'), false);
      assert.deepEqual(meB.data.user.savedPropertyIds, ['PROP-BLR-005']);
      assert.equal(meB.data.user.onboardingPreferences, undefined);

      // Seeker A cannot overwrite providerAccountType via profile endpoint
      const seekerEscalate = await apiRequest(instanceB.baseUrl, '/api/auth/profile', {
        method: 'PATCH',
        token: seekerAToken,
        body: {
          fullName: 'Seeker Alpha',
          persona: 'Student',
          preferredLocality: 'Koramangala',
          providerAccountType: 'Builder / Developer',
        },
      });
      assert.equal(seekerEscalate.status, 403);
    } finally {
      await instanceB.close();
    }
  });

  await t.test('5. Provider account type persists across restarts and updates cleanly', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const instanceA = await startTestAppInstance();
    try {
      const regProv = await apiRequest(instanceA.baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Greenfield Builders',
          email: `prefs-prov-${suffix}@example.com`,
          password: seekerAPassword,
          role: 'owner',
          providerAccountType: 'Builder / Developer',
        },
      });
      assert.equal(regProv.status, 201);
      assert.equal(regProv.data.user.providerAccountType, 'Builder / Developer');
      providerToken = regProv.data.sessionToken;
      providerId = regProv.data.user.id;

      const regAdmin = await apiRequest(instanceA.baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Prefs Admin',
          email: `prefs-admin-${suffix}@example.com`,
          password: seekerAPassword,
          role: 'admin',
          adminInviteCode: process.env.ADMIN_INVITE_CODE,
        },
      });
      assert.equal(regAdmin.status, 201);
      adminToken = regAdmin.data.sessionToken;
    } finally {
      await instanceA.close();
    }

    const instanceB = await startTestAppInstance();
    try {
      const meProv = await apiRequest(instanceB.baseUrl, '/api/auth/me', { token: providerToken });
      assert.equal(meProv.status, 200);
      assert.equal(meProv.data.user.providerAccountType, 'Builder / Developer');

      const updateProv = await apiRequest(instanceB.baseUrl, '/api/auth/profile', {
        method: 'PATCH',
        token: providerToken,
        body: {
          fullName: 'Greenfield Builders LLP',
          persona: 'Startup / Business',
          preferredLocality: 'Whitefield',
          providerAccountType: 'PG & Co-Living Operator',
        },
      });
      assert.equal(updateProv.status, 200);
      assert.equal(updateProv.data.user.providerAccountType, 'PG & Co-Living Operator');

      const adminUsers = await apiRequest(instanceB.baseUrl, '/api/admin/users', {
        token: adminToken,
      });
      assert.equal(adminUsers.status, 200);
      const foundProv = adminUsers.data.users.find((u: UserProfile) => u.id === providerId);
      assert.equal(foundProv?.providerAccountType, 'PG & Co-Living Operator');
    } finally {
      await instanceB.close();
    }
  });

  await t.test('6. Property view-count persistence survives restarts and prevents arbitrary client overwrite', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const instanceA = await startTestAppInstance();
    try {
      // Sending an arbitrary count in body cannot overwrite metric; increments strictly by 1
      const v1 = await apiRequest(instanceA.baseUrl, '/api/properties/PROP-BLR-001/view', {
        method: 'POST',
        body: { views: 999999, view_count: 999999 },
      });
      assert.equal(v1.status, 200);
      assert.equal(v1.data.views, 1);

      const v2 = await apiRequest(instanceA.baseUrl, '/api/properties/PROP-BLR-001/view', {
        method: 'POST',
      });
      assert.equal(v2.status, 200);
      assert.equal(v2.data.views, 2);
    } finally {
      await instanceA.close();
    }

    const instanceB = await startTestAppInstance();
    try {
      const v3 = await apiRequest(instanceB.baseUrl, '/api/properties/PROP-BLR-001/view', {
        method: 'POST',
      });
      assert.equal(v3.status, 200);
      assert.equal(v3.data.views, 3);

      const seekerDenied = await apiRequest(instanceB.baseUrl, '/api/manage/view-counts', {
        token: seekerAToken,
      });
      assert.equal(seekerDenied.status, 403);

      const providerCounts = await apiRequest(instanceB.baseUrl, '/api/manage/view-counts', {
        token: providerToken,
      });
      assert.equal(providerCounts.status, 200);
      assert.equal(providerCounts.data.viewsById['PROP-BLR-001'], 3);

      const analyticsRes = await apiRequest(instanceB.baseUrl, '/api/admin/platform-analytics', {
        token: adminToken,
      });
      assert.equal(analyticsRes.status, 200);
      assert.equal(analyticsRes.data.engagement.viewsByPropertyId['PROP-BLR-001'], 3);
    } finally {
      await instanceB.close();
    }
  });

  await t.test('7. Supabase errors return explicit 503 errors and NEVER silently fall back to local JSON', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: false,
      tableProbeReason: 'PGRST205 missing table public.user_preferences',
      client: mockClient,
    });

    if (localPrefsFile && fs.existsSync(localPrefsFile)) {
      fs.unlinkSync(localPrefsFile);
    }

    dbState.failMessage = 'connection timeout to Supabase PostgreSQL';
    const instance = await startTestAppInstance();
    try {
      await assert.rejects(
        () =>
          saveUserOnboardingPreferences('USER-FAIL-TEST', {
            completed: true,
            minBudget: 10000,
            maxBudget: 30000,
          }),
        (err: unknown) => err instanceof PreferencesPersistenceError && err.statusCode === 503
      );

      await assert.rejects(
        () => toggleUserSavedProperty('USER-FAIL-TEST', 'PROP-BLR-001'),
        (err: unknown) => err instanceof PreferencesPersistenceError && err.statusCode === 503
      );

      await assert.rejects(
        () => incrementPropertyViewCount('PROP-BLR-001'),
        (err: unknown) => err instanceof PreferencesPersistenceError && err.statusCode === 503
      );

      const onboardingFailRes = await apiRequest(instance.baseUrl, '/api/auth/onboarding', {
        method: 'PATCH',
        token: seekerAToken,
        body: { completed: true, minBudget: 15000, maxBudget: 40000 },
      });
      assert.equal(onboardingFailRes.status, 503);
      assert.match(onboardingFailRes.data.error, /Refusing silent local fallback/i);

      const toggleFailRes = await apiRequest(instance.baseUrl, '/api/saved-properties/toggle', {
        method: 'POST',
        token: seekerAToken,
        body: { propertyId: 'PROP-BLR-001' },
      });
      assert.equal(toggleFailRes.status, 503);

      const viewFailRes = await apiRequest(instance.baseUrl, '/api/properties/PROP-BLR-001/view', {
        method: 'POST',
      });
      assert.equal(viewFailRes.status, 503);

      const viewCountsFailRes = await apiRequest(instance.baseUrl, '/api/manage/view-counts', {
        token: providerToken,
      });
      assert.equal(viewCountsFailRes.status, 503);

      // Must NOT have silently written to local JSON fallback
      assert.equal(localPrefsFile ? fs.existsSync(localPrefsFile) : false, false);
    } finally {
      dbState.failMessage = null;
      await instance.close();
    }
  });

  await t.test('8. Local development fallback still works when Supabase is intentionally unconfigured', async () => {
    setPreferencesStoreClientOverride({ mode: 'local-isolated' });
    if (localPrefsFile && fs.existsSync(localPrefsFile)) {
      fs.unlinkSync(localPrefsFile);
    }

    const status = await getPreferencesStorageStatus();
    assert.equal(status.storageMode, 'local-fallback');
    assert.equal(status.tablesReady, false);

    await saveUserOnboardingPreferences('LOCAL-DEV-USER', {
      completed: true,
      preferredLocalities: ['Indiranagar'],
      minBudget: 18000,
      maxBudget: 42000,
    });
    await saveProviderAccountType('LOCAL-DEV-OWNER', 'Landlord');
    const toggle = await toggleUserSavedProperty('LOCAL-DEV-USER', 'PROP-BLR-002');
    const views = await incrementPropertyViewCount('PROP-BLR-002');

    assert.deepEqual(toggle.savedPropertyIds, ['PROP-BLR-002']);
    assert.equal(views, 1);

    const ext = await getUserPreferencesExtension('LOCAL-DEV-USER');
    assert.equal(ext?.onboardingPreferences?.completed, true);
    assert.deepEqual(ext?.savedPropertyIds, ['PROP-BLR-002']);
    assert.equal((await getUserPreferencesExtension('LOCAL-DEV-OWNER'))?.providerAccountType, 'Landlord');
    assert.equal((await getAllPropertyViewCounts())['PROP-BLR-002'], 1);

    if (localPrefsFile) {
      assert.equal(fs.existsSync(localPrefsFile), true);
    }
  });

  await t.test('9. Existing API compatibility (/api/db/status & /api/admin/db/migration-sql)', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const instance = await startTestAppInstance();
    try {
      const dbStatusRes = await apiRequest(instance.baseUrl, '/api/db/status');
      assert.equal(dbStatusRes.status, 200);
      assert.equal(dbStatusRes.data.preferencesPersistence.storageMode, 'supabase-postgres');
      assert.equal(dbStatusRes.data.preferencesPersistence.tablesReady, true);

      const sqlRes = await apiRequest(instance.baseUrl, '/api/admin/db/migration-sql', {
        token: adminToken,
      });
      assert.equal(sqlRes.status, 200);
      const filenames = sqlRes.data.migrations.map((m: { filename: string }) => m.filename);
      assert.equal(filenames.includes('005_user_preferences_and_metrics.sql'), true);
    } finally {
      await instance.close();
    }
  });

  await t.test('10. Concurrent upserts across columns, rows, users, and view metrics do not overwrite unrelated data', async () => {
    setPreferencesStoreClientOverride({
      mode: 'mock-supabase',
      configured: true,
      tableReady: true,
      client: mockClient,
    });

    const concurrentUserId = 'CONCURRENT-USER-1';
    const otherUserId = 'CONCURRENT-USER-2';

    // Concurrent updates across onboarding_preferences + provider_account_type + watchlist + views + second user
    await Promise.all([
      saveUserOnboardingPreferences(concurrentUserId, {
        completed: true,
        preferredLocalities: ['Jayanagar'],
        minBudget: 20000,
        maxBudget: 50000,
      }),
      saveProviderAccountType(concurrentUserId, 'Real-Estate Agent / Broker'),
      toggleUserSavedProperty(concurrentUserId, 'PROP-BLR-001'),
      toggleUserSavedProperty(concurrentUserId, 'PROP-BLR-003'),
      saveUserOnboardingPreferences(otherUserId, {
        completed: true,
        preferredLocalities: ['Electronic City'],
        minBudget: 9000,
        maxBudget: 18000,
      }),
      incrementPropertyViewCount('PROP-BLR-007'),
      incrementPropertyViewCount('PROP-BLR-007'),
      incrementPropertyViewCount('PROP-BLR-007'),
      incrementPropertyViewCount('PROP-BLR-007'),
    ]);

    const [ext1, ext2, hydratedList, viewCounts] = await Promise.all([
      getUserPreferencesExtension(concurrentUserId),
      getUserPreferencesExtension(otherUserId),
      hydrateUserProfilesList([
        {
          id: concurrentUserId,
          fullName: 'Concurrent One',
          email: 'c1@example.com',
          role: 'owner',
          persona: 'Working Professional',
          preferredLocality: 'Jayanagar',
          isVerified: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: otherUserId,
          fullName: 'Concurrent Two',
          email: 'c2@example.com',
          role: 'user',
          persona: 'Student',
          preferredLocality: 'Electronic City',
          isVerified: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]),
      getAllPropertyViewCounts(),
    ]);

    assert.equal(ext1?.onboardingPreferences?.completed, true);
    assert.deepEqual(ext1?.onboardingPreferences?.preferredLocalities, ['Jayanagar']);
    assert.equal(ext1?.providerAccountType, 'Real-Estate Agent / Broker');
    assert.equal(ext1?.savedPropertyIds?.includes('PROP-BLR-001'), true);
    assert.equal(ext1?.savedPropertyIds?.includes('PROP-BLR-003'), true);

    assert.deepEqual(ext2?.onboardingPreferences?.preferredLocalities, ['Electronic City']);
    assert.equal(ext2?.providerAccountType, undefined);
    assert.equal(ext2?.savedPropertyIds, undefined);

    assert.equal(hydratedList[0].providerAccountType, 'Real-Estate Agent / Broker');
    assert.equal(hydratedList[0].onboardingPreferences?.maxBudget, 50000);
    assert.deepEqual(hydratedList[1].onboardingPreferences?.preferredLocalities, ['Electronic City']);
    assert.equal(viewCounts['PROP-BLR-007'], 4);
  });

  await t.test(
    '11. Missing Migration 005 schema tables isolate core auth and admin routes without silent local fallback',
    async () => {
      setPreferencesStoreClientOverride({
        mode: 'mock-supabase',
        configured: true,
        tableReady: false,
        tableProbeReason:
          'Migration 005 tables (user_preferences / user_saved_properties / property_view_metrics) have not been applied yet.',
        client: mockClient,
      });

      if (localPrefsFile && fs.existsSync(localPrefsFile)) {
        fs.unlinkSync(localPrefsFile);
      }

      dbState.failMessage = "Could not find the table 'public.user_preferences' in the schema cache";
      const instance = await startTestAppInstance();
      try {
        // Core auth & session restoration must succeed cleanly before Migration 005 is run
        const meRes = await apiRequest(instance.baseUrl, '/api/auth/me', { token: seekerAToken });
        assert.equal(meRes.status, 200);
        assert.equal(meRes.data.user.email, seekerAEmail);

        const loginRes = await apiRequest(instance.baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { email: seekerAEmail, password: seekerAPassword },
        });
        assert.equal(loginRes.status, 200);
        assert.equal(loginRes.data.user.email, seekerAEmail);

        const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        const regOwnerRes = await apiRequest(instance.baseUrl, '/api/auth/register', {
          method: 'POST',
          body: {
            fullName: 'Pending Migration Provider',
            email: `prefs-pending-owner-${suffix}@example.com`,
            password: seekerAPassword,
            role: 'owner',
            providerAccountType: 'Landlord',
          },
        });
        assert.equal(regOwnerRes.status, 201);
        assert.equal(regOwnerRes.data.user.role, 'owner');

        const profileUpdateRes = await apiRequest(instance.baseUrl, '/api/auth/profile', {
          method: 'PATCH',
          token: regOwnerRes.data.sessionToken,
          body: {
            fullName: 'Pending Migration Provider Updated',
            persona: 'Startup / Business',
            preferredLocality: 'Indiranagar',
            providerAccountType: 'Landlord',
          },
        });
        assert.equal(profileUpdateRes.status, 200);
        assert.equal(profileUpdateRes.data.user.fullName, 'Pending Migration Provider Updated');

        const adminUsersRes = await apiRequest(instance.baseUrl, '/api/admin/users', {
          token: adminToken,
        });
        assert.equal(adminUsersRes.status, 200);
        assert.equal(Array.isArray(adminUsersRes.data.users), true);

        const analyticsRes = await apiRequest(instance.baseUrl, '/api/admin/platform-analytics', {
          token: adminToken,
        });
        assert.equal(analyticsRes.status, 200);
        assert.deepEqual(analyticsRes.data.engagement.viewsByPropertyId, {});

        // Explicit Migration 005 preference/watchlist/view operations still return 503 cleanly
        const onboardingFailRes = await apiRequest(instance.baseUrl, '/api/auth/onboarding', {
          method: 'PATCH',
          token: seekerAToken,
          body: { completed: true, minBudget: 15000, maxBudget: 40000 },
        });
        assert.equal(onboardingFailRes.status, 503);
        assert.match(onboardingFailRes.data.error, /Refusing silent local fallback/i);

        const toggleFailRes = await apiRequest(instance.baseUrl, '/api/saved-properties/toggle', {
          method: 'POST',
          token: seekerAToken,
          body: { propertyId: 'PROP-BLR-001' },
        });
        assert.equal(toggleFailRes.status, 503);

        const viewFailRes = await apiRequest(instance.baseUrl, '/api/properties/PROP-BLR-001/view', {
          method: 'POST',
        });
        assert.equal(viewFailRes.status, 503);

        const viewCountsFailRes = await apiRequest(instance.baseUrl, '/api/manage/view-counts', {
          token: providerToken,
        });
        assert.equal(viewCountsFailRes.status, 503);

        // Non-schema runtime DB errors must still fail loudly (never silently ignored)
        dbState.failMessage = 'connection timeout to Supabase PostgreSQL';
        const meOutageRes = await apiRequest(instance.baseUrl, '/api/auth/me', {
          token: seekerAToken,
        });
        assert.equal(meOutageRes.status, 503);

        assert.equal(localPrefsFile ? fs.existsSync(localPrefsFile) : false, false);
      } finally {
        dbState.failMessage = null;
        await instance.close();
      }
    }
  );

  await t.test(
    '12. Per-user Recommendation Preferences persist across refreshes & restarts, stay isolated per user, and fail loudly on missing Migration 005',
    async () => {
      setPreferencesStoreClientOverride({
        mode: 'mock-supabase',
        configured: true,
        tableReady: true,
        client: mockClient,
      });

      const instanceA = await startTestAppInstance();
      try {
        // 12a. Unauthenticated requests rejected with 401
        const unauthGet = await apiRequest(
          instanceA.baseUrl,
          '/api/auth/recommendation-preferences'
        );
        assert.equal(unauthGet.status, 401);

        const unauthPut = await apiRequest(
          instanceA.baseUrl,
          '/api/auth/recommendation-preferences',
          {
            method: 'PUT',
            body: { targetLocality: 'Whitefield' },
          }
        );
        assert.equal(unauthPut.status, 401);

        // 12b. Seeker A saves custom recommendation preferences (including whitespace locality alias)
        const saveResA = await apiRequest(
          instanceA.baseUrl,
          '/api/auth/recommendation-preferences',
          {
            method: 'PUT',
            token: seekerAToken,
            body: {
              userType: 'Student',
              preferredCategory: 'Student PG',
              targetLocality: '  white field  ',
              minBudget: 6000,
              maxBudget: 10000,
              maxDistanceKm: 2.5,
              requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
              requiresMetro: false,
              minCommunityScore: 80,
              preferredBhk: 'Any',
              preferredFurnishing: 'Any',
              strictLocality: true,
              strictCategory: true,
              strictBudget: true,
              weights: { budget: 35, location: 25, amenities: 15, transport: 15, community: 10 },
            },
          }
        );
        assert.equal(saveResA.status, 200);
        assert.equal(saveResA.data.recommendationPreferences.targetLocality, 'Whitefield');
        assert.equal(saveResA.data.recommendationPreferences.preferredCategory, 'Student PG');
        assert.equal(saveResA.data.recommendationPreferences.maxBudget, 10000);
        assert.equal(saveResA.data.user.recommendationPreferences.targetLocality, 'Whitefield');
        // Existing onboardingPreferences on Seeker A remain intact
        assert.equal(saveResA.data.user.onboardingPreferences?.completed, true);
        // Internal envelope key never leaks onto onboardingPreferences
        assert.equal(
          (saveResA.data.user.onboardingPreferences as any)?._recommendationPreferences,
          undefined
        );

        // 12c. Seeker B sees null initially (strict per-user isolation) and saves separate preferences
        const getBInitial = await apiRequest(
          instanceA.baseUrl,
          '/api/auth/recommendation-preferences',
          { token: seekerBToken }
        );
        assert.equal(getBInitial.status, 200);
        assert.equal(getBInitial.data.recommendationPreferences, null);

        const saveResB = await apiRequest(
          instanceA.baseUrl,
          '/api/auth/recommendation-preferences',
          {
            method: 'PUT',
            token: seekerBToken,
            body: {
              userType: 'Startup / Business',
              preferredCategory: 'Commercial',
              targetLocality: 'Indiranagar',
              minBudget: 50000,
              maxBudget: 120000,
              strictLocality: true,
              strictCategory: true,
              strictBudget: true,
            },
          }
        );
        assert.equal(saveResB.status, 200);
        assert.equal(saveResB.data.recommendationPreferences.targetLocality, 'Indiranagar');
        assert.equal(saveResB.data.recommendationPreferences.preferredCategory, 'Commercial');
      } finally {
        await instanceA.close();
      }

      // 12d. Simulated page refresh + container restart loads Seeker A & B preferences accurately
      const instanceB = await startTestAppInstance();
      try {
        const meRefreshA = await apiRequest(instanceB.baseUrl, '/api/auth/me', {
          token: seekerAToken,
        });
        assert.equal(meRefreshA.status, 200);
        assert.equal(meRefreshA.data.user.recommendationPreferences.targetLocality, 'Whitefield');
        assert.equal(
          meRefreshA.data.user.recommendationPreferences.preferredCategory,
          'Student PG'
        );
        assert.equal(meRefreshA.data.user.recommendationPreferences.maxBudget, 10000);
        assert.equal(meRefreshA.data.user.onboardingPreferences?.completed, true);

        const meRefreshB = await apiRequest(instanceB.baseUrl, '/api/auth/me', {
          token: seekerBToken,
        });
        assert.equal(meRefreshB.status, 200);
        assert.equal(meRefreshB.data.user.recommendationPreferences.targetLocality, 'Indiranagar');
        assert.equal(
          meRefreshB.data.user.recommendationPreferences.preferredCategory,
          'Commercial'
        );

        // Saving onboarding AFTER recommendationPreferences preserves recommendationPreferences
        const onboardingAfter = await apiRequest(instanceB.baseUrl, '/api/auth/onboarding', {
          method: 'PATCH',
          token: seekerAToken,
          body: {
            completed: true,
            preferredLocalities: ['HSR Layout'],
            minBudget: 9000,
            maxBudget: 18000,
          },
        });
        assert.equal(onboardingAfter.status, 200);
        assert.equal(
          onboardingAfter.data.user.recommendationPreferences.targetLocality,
          'Whitefield'
        );
        assert.deepEqual(onboardingAfter.data.user.onboardingPreferences.preferredLocalities, [
          'HSR Layout',
        ]);

        // 12e. Missing Migration 005 schema rejects save with 503 and refuses silent fallback
        dbState.failMessage =
          "Could not find the table 'public.user_preferences' in the schema cache";
        const failSave = await apiRequest(
          instanceB.baseUrl,
          '/api/auth/recommendation-preferences',
          {
            method: 'PUT',
            token: seekerAToken,
            body: { targetLocality: 'Whitefield', preferredCategory: 'Student PG' },
          }
        );
        assert.equal(failSave.status, 503);
        assert.match(failSave.data.error, /Refusing silent local fallback/i);
      } finally {
        dbState.failMessage = null;
        await instanceB.close();
      }
    }
  );
});

