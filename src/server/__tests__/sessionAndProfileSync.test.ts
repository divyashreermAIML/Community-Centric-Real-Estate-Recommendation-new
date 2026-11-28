/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

process.env.CREDS_DISABLE_AUTOSTART = 'true';

import { resolveWritableDataDir } from '../dataDir.ts';
import {
  SHORT_LIVED_TOKEN_TTL_MS,
  signSessionToken,
} from '../authStore.ts';
import {
  checkSupabaseReady,
  getSupabaseAdmin,
} from '../supabaseClient.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { DEFAULT_PREFERENCES } from '../../utils/storage.ts';
import { derivePreferencesFromUser } from '../../utils/profilePreferences.ts';
import { rankProperties } from '../../utils/recommendationEngine.ts';
import { RecommendationPage } from '../../pages/RecommendationPage.tsx';
import { SearchPage } from '../../pages/SearchPage.tsx';
import type { UserProfile } from '../../types/auth.ts';

let server: http.Server;
let closeSessionStore: (() => Promise<void>) | undefined;
let baseUrl = '';

const FILES_TO_SNAPSHOT = [
  'users.json',
  'properties.json',
  'verification_logs.json',
  'enquiries.json',
  'sessions.json',
];
const fileSnapshots = new Map<string, string | null>();
const createdSupabaseUserIds: string[] = [];

function extractSetCookies(res: globalThis.Response): string[] {
  const headersAny = res.headers as unknown as {
    getSetCookie?: () => string[];
  };
  return typeof headersAny.getSetCookie === 'function'
    ? headersAny.getSetCookie()
    : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie') as string]
      : [];
}

async function apiRequest(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: any; rawSetCookies: string[]; cookiePairs: string[] }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }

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
  const rawSetCookies = extractSetCookies(res);
  const cookiePairs = rawSetCookies.map((raw) => raw.split(';')[0]?.trim()).filter(Boolean);
  return { status: res.status, data, rawSetCookies, cookiePairs };
}

before(async () => {
  const dataDir = resolveWritableDataDir();
  if (dataDir) {
    for (const name of FILES_TO_SNAPSHOT) {
      const filePath = path.join(dataDir, name);
      fileSnapshots.set(
        filePath,
        fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null
      );
    }
  }

  const { createApp } = await import('../../../server.ts');
  const app = await createApp({ skipFrontendMiddleware: true });
  closeSessionStore = app.locals.closeSessionStore as (() => Promise<void>) | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await closeSessionStore?.();

  const dbReady = await checkSupabaseReady();
  if (dbReady.configured && dbReady.schemaReady && createdSupabaseUserIds.length > 0) {
    const admin = getSupabaseAdmin();
    if (admin) {
      await admin.from('users').delete().in('id', createdSupabaseUserIds);
    }
  }

  for (const [filePath, previousContent] of fileSnapshots.entries()) {
    if (previousContent === null) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      fs.writeFileSync(filePath, previousContent, { mode: 0o600 });
    }
  }
});

test('Profile Completion, MCDA Synchronization & Iframe Session Persistence Suite', async (t) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `seeker-${suffix}@example.com`;
  const password = 'Password123!';
  let registeredUser!: UserProfile;
  let sessionCookie = '';
  let sessionToken = '';

  await t.test('1. Signup issues HTTP-only cookie and short-lived sessionToken without exposing secrets', async () => {
    const reg = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Aarav Menon',
        email,
        password,
        role: 'user',
        persona: 'Student',
        preferredLocality: 'Koramangala',
      },
    });

    assert.equal(reg.status, 201);
    assert.ok(reg.data.user?.id);
    assert.equal(reg.data.user.persona, 'Student');
    assert.equal(reg.data.user.preferredLocality, 'Koramangala');
    assert.equal(reg.data.user.passwordHash, undefined);
    createdSupabaseUserIds.push(reg.data.user.id);

    const rawSidCookie = reg.rawSetCookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(rawSidCookie, 'Must set creds.sid session cookie');
    assert.match(rawSidCookie, /HttpOnly/i, 'Session cookie must be HttpOnly');
    sessionCookie = reg.cookiePairs.find((c) => c.startsWith('creds.sid=')) || '';
    assert.ok(sessionCookie);

    assert.ok(reg.data.sessionToken, 'Must issue short-lived fallback sessionToken');
    assert.equal(typeof reg.data.sessionExpiresAt, 'number');
    const ttl = reg.data.sessionExpiresAt - Date.now();
    assert.ok(ttl > 60_000 && ttl <= SHORT_LIVED_TOKEN_TTL_MS + 5_000, 'Fallback token must be short-lived (<= 2h)');

    registeredUser = reg.data.user;
    sessionToken = reg.data.sessionToken;
  });

  await t.test('2. Profile update saves persona & preferredLocality cleanly', async () => {
    const updateRes = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token: sessionToken,
      body: {
        fullName: 'Aarav Menon',
        persona: 'Working Professional',
        preferredLocality: 'Indiranagar',
        organizationOrCollege: 'Bengaluru FinTech Labs',
      },
    });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.user.persona, 'Working Professional');
    assert.equal(updateRes.data.user.preferredLocality, 'Indiranagar');
    registeredUser = updateRes.data.user;
  });

  await t.test('3. Simulated page reload restores session via HTTP-only cookie OR strict-iframe sessionStorage token', async () => {
    // 3a. Cookie-only reload (standard browser)
    const reloadCookie = await apiRequest('/api/auth/me', {
      cookie: sessionCookie,
    });
    assert.equal(reloadCookie.status, 200);
    assert.equal(reloadCookie.data.user?.id, registeredUser.id);
    assert.equal(reloadCookie.data.user?.persona, 'Working Professional');
    assert.equal(reloadCookie.data.user?.preferredLocality, 'Indiranagar');

    // 3b. Strict iframe reload (cookies blocked; sessionStorage fallback Bearer token only)
    const reloadBearer = await apiRequest('/api/auth/me', {
      token: sessionToken,
    });
    assert.equal(reloadBearer.status, 200);
    assert.equal(reloadBearer.data.user?.id, registeredUser.id);
    assert.equal(reloadBearer.data.user?.persona, 'Working Professional');
    assert.equal(reloadBearer.data.user?.preferredLocality, 'Indiranagar');
    assert.ok(reloadBearer.data.sessionToken, 'Active /api/auth/me refreshes short-lived tab token');
    sessionToken = reloadBearer.data.sessionToken;
  });

  await t.test('4. Expired short-lived fallback tokens are rejected on server', async () => {
    const expiredToken = signSessionToken(registeredUser, undefined, -5_000);
    const meExpired = await apiRequest('/api/auth/me', { token: expiredToken });
    assert.equal(meExpired.status, 200);
    assert.equal(meExpired.data.user, null);

    const profileExpired = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token: expiredToken,
      body: { fullName: 'Expired Attempt' },
    });
    assert.equal(profileExpired.status, 401);
  });

  await t.test('5. Logout invalidates both cookie session and sid-bound iframe token on server', async () => {
    // Logout using Bearer token only (simulating strict iframe logout)
    const logoutRes = await apiRequest('/api/auth/logout', {
      method: 'POST',
      token: sessionToken,
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.data.success, true);

    // Replaying revoked Bearer token fails
    const meAfterBearerLogout = await apiRequest('/api/auth/me', { token: sessionToken });
    assert.equal(meAfterBearerLogout.status, 200);
    assert.equal(meAfterBearerLogout.data.user, null);

    const patchAfterLogout = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token: sessionToken,
      body: { fullName: 'Revoked Token' },
    });
    assert.equal(patchAfterLogout.status, 401);

    // Replaying destroyed HTTP-only cookie fails
    const meAfterCookieLogout = await apiRequest('/api/auth/me', { cookie: sessionCookie });
    assert.equal(meAfterCookieLogout.status, 200);
    assert.equal(meAfterCookieLogout.data.user, null);
  });

  await t.test('6. Re-login restores persisted persona and preferredLocality', async () => {
    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.persona, 'Working Professional');
    assert.equal(loginRes.data.user.preferredLocality, 'Indiranagar');
    registeredUser = loginRes.data.user;
  });

  await t.test('7. Profile-to-MCDA synchronization & Wizard / Search views apply persona and preferredLocality', () => {
    const syncedPrefs = derivePreferencesFromUser(registeredUser, DEFAULT_PREFERENCES);
    assert.equal(syncedPrefs.userType, 'Working Professional');
    assert.equal(syncedPrefs.preferredCategory, 'Residential');
    assert.equal(syncedPrefs.targetLocality, 'Indiranagar');
    assert.equal(syncedPrefs.requiresMetro, true);

    const publicProps = INITIAL_PROPERTIES.filter(
      (p) => p.id !== 'PROP-BLR-004' && p.id !== 'PROP-BLR-009'
    );
    const ranked = rankProperties(publicProps, syncedPrefs);
    assert.ok(ranked.length > 0, 'Ranked results must be generated from profile preferences');
    assert.equal(
      ranked[0].property.locality,
      'Indiranagar',
      'Top MCDA recommendation must prioritize user preferredLocality (Indiranagar)'
    );

    // Verify Startup persona maps cleanly as well
    const startupPrefs = derivePreferencesFromUser(
      { persona: 'Startup / Business', preferredLocality: 'Koramangala' },
      DEFAULT_PREFERENCES
    );
    assert.equal(startupPrefs.preferredCategory, 'Commercial');
    assert.equal(startupPrefs.targetLocality, 'Koramangala');

    // Render RecommendationPage with synced preferences (simulating navigation from ProfilePage -> MCDA Wizard)
    const wizardHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: publicProps,
        preferences: syncedPrefs,
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(
      wizardHtml.includes('Indiranagar'),
      'MCDA Recommendation Wizard must reflect synced preferredLocality'
    );
    assert.ok(
      wizardHtml.includes(ranked[0].property.name),
      'MCDA Wizard must render the top profile-matched Indiranagar listing'
    );

    // Render SearchPage with synced preferredLocality (simulating ProfilePage -> Search navigation)
    const searchHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: publicProps,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
        initialLocality: syncedPrefs.targetLocality,
      })
    );
    assert.ok(
      searchHtml.includes('· Indiranagar') || searchHtml.includes('Indiranagar'),
      'SearchPage must apply initialLocality from saved user profile'
    );
  });
});
