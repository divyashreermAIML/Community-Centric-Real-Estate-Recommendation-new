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
import { checkSupabaseReady, getSupabaseAdmin } from '../supabaseClient.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../../data/illustrativeDemoProperties.ts';
import { DEFAULT_PREFERENCES } from '../../utils/storage.ts';
import { derivePreferencesFromUser } from '../../utils/profilePreferences.ts';
import { evaluateRecommendations } from '../../utils/recommendationEngine.ts';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { Navbar } from '../../components/layout/Navbar.tsx';
import { HomePage } from '../../pages/HomePage.tsx';
import { SearchPage } from '../../pages/SearchPage.tsx';
import { ComparePage } from '../../pages/ComparePage.tsx';
import { RecommendationPage } from '../../pages/RecommendationPage.tsx';
import { ProtectedView } from '../../components/auth/ProtectedView.tsx';
import type { UserProfile } from '../../types/auth.ts';
import type { Property } from '../../types/property.ts';

let server: http.Server;
let closeSessionStore: (() => Promise<void>) | undefined;
let baseUrl = '';

const FILES_TO_SNAPSHOT = [
  'users.json',
  'properties.json',
  'verification_logs.json',
  'enquiries.json',
  'sessions.json',
  'feedback.json',
];
const fileSnapshots = new Map<string, string | null>();
const createdSupabaseUserIds: string[] = [];
const createdSupabaseEnquiryIds: string[] = [];

function htmlIncludes(html: string, text: string): boolean {
  const normalizedHtml = html.replaceAll('&amp;', '&');
  return normalizedHtml.includes(text);
}

async function apiRequest(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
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
  return { status: res.status, data };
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
  if (dbReady.configured && dbReady.schemaReady) {
    const admin = getSupabaseAdmin();
    if (admin) {
      if (createdSupabaseEnquiryIds.length > 0) {
        await admin.from('property_enquiries').delete().in('id', createdSupabaseEnquiryIds);
      }
      if (createdSupabaseUserIds.length > 0) {
        await admin.from('users').delete().in('id', createdSupabaseUserIds);
      }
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

test('Role vs. Persona Access Control & Unrestricted Student User Experience Suite', async (t) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const password = 'StudentPass123!';

  let studentUser!: UserProfile;
  let studentToken = '';
  let ownerToken = '';
  let allPublicProperties: Property[] = [];

  const catalogProps = [...INITIAL_PROPERTIES, ...ILLUSTRATIVE_DEMO_PROPERTIES].filter(
    (p) => p.id !== 'PROP-BLR-004' && p.id !== 'PROP-BLR-009'
  );

  await t.test('Setup: Register normal user with Student persona and an owner user', async () => {
    const studentReg = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Rohan Student',
        email: `student-${suffix}@example.com`,
        password,
        role: 'user',
        persona: 'Student',
        preferredLocality: 'Koramangala',
        organizationOrCollege: 'Christ University',
      },
    });
    assert.equal(studentReg.status, 201);
    assert.equal(studentReg.data.user.role, 'user');
    assert.equal(studentReg.data.user.persona, 'Student');
    studentUser = studentReg.data.user;
    studentToken = studentReg.data.sessionToken;
    createdSupabaseUserIds.push(studentUser.id);

    const ownerReg = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Meera Owner',
        email: `owner-${suffix}@example.com`,
        password,
        role: 'owner',
        persona: 'Startup / Business',
        preferredLocality: 'Indiranagar',
      },
    });
    assert.equal(ownerReg.status, 201);
    assert.equal(ownerReg.data.user.role, 'owner');
    ownerToken = ownerReg.data.sessionToken;
    createdSupabaseUserIds.push(ownerReg.data.user.id);
  });

  await t.test('1. Student normal user can access Residential Search (API + SearchPage UI)', async () => {
    const res = await apiRequest('/api/properties?category=Residential', {
      token: studentToken,
    });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data.properties));
    assert.ok(
      res.data.properties.length > 0,
      'Student user must receive Residential properties from /api/properties'
    );
    assert.ok(
      res.data.properties.every((p: Property) => p.category === 'Residential'),
      'Filtered Residential query must return Residential listings'
    );

    const residentialHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: catalogProps,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
        initialCategory: 'Residential',
      })
    );
    assert.ok(residentialHtml.includes('Residential'));
    const firstRes = catalogProps.find((p) => p.category === 'Residential');
    assert.ok(firstRes && residentialHtml.includes(firstRes.name));
  });

  await t.test('2. Student normal user can access Commercial Search (API + SearchPage UI)', async () => {
    const res = await apiRequest('/api/properties?category=Commercial', {
      token: studentToken,
    });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data.properties));
    assert.ok(
      res.data.properties.length > 0,
      'Student user must receive Commercial properties (offices/coworking/shops)'
    );
    assert.ok(
      res.data.properties.every((p: Property) => p.category === 'Commercial'),
      'Filtered Commercial query must return Commercial listings'
    );

    const commercialHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: catalogProps,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
        initialCategory: 'Commercial',
      })
    );
    const firstComm = catalogProps.find((p) => p.category === 'Commercial');
    assert.ok(firstComm && htmlIncludes(commercialHtml, firstComm.name));
  });

  await t.test('3. Student normal user can access full Property Search, Details, Enquiries & Historical Insights', async () => {
    const allRes = await apiRequest('/api/properties', { token: studentToken });
    assert.equal(allRes.status, 200);
    allPublicProperties = allRes.data.properties;

    const categories = new Set(allPublicProperties.map((p) => p.category));
    assert.ok(categories.has('Student PG'), 'Full catalog includes Student PG');
    assert.ok(categories.has('Residential'), 'Full catalog includes Residential');
    assert.ok(categories.has('Commercial'), 'Full catalog includes Commercial');

    // Default SearchPage (no preset) shows ALL categories, never locked to Student PG
    const defaultSearchHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: catalogProps,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    const samplePg = catalogProps.find((p) => p.category === 'Student PG')!;
    const sampleRes = catalogProps.find((p) => p.category === 'Residential')!;
    const sampleCom = catalogProps.find((p) => p.category === 'Commercial')!;
    assert.ok(htmlIncludes(defaultSearchHtml, samplePg.name));
    assert.ok(htmlIncludes(defaultSearchHtml, sampleRes.name));
    assert.ok(htmlIncludes(defaultSearchHtml, sampleCom.name));

    // Student user can read details of a Commercial or Residential property and submit an enquiry
    const targetCommercial = allPublicProperties.find((p) => p.category === 'Commercial')!;
    const detailRes = await apiRequest(`/api/properties/${targetCommercial.id}`, {
      token: studentToken,
    });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.property.id, targetCommercial.id);

    const enqRes = await apiRequest(`/api/properties/${targetCommercial.id}/enquiries`, {
      method: 'POST',
      token: studentToken,
      body: {
        senderName: studentUser.fullName,
        senderEmail: studentUser.email,
        message: 'Interested in viewing this commercial office space for a startup team.',
      },
    });
    assert.equal(enqRes.status, 201);
    assert.ok(enqRes.data.enquiry?.id);
    createdSupabaseEnquiryIds.push(enqRes.data.enquiry.id);

    // Student user can view their own submitted enquiries
    const myEnqRes = await apiRequest('/api/enquiries/mine', { token: studentToken });
    assert.equal(myEnqRes.status, 200);
    assert.ok(
      myEnqRes.data.enquiries.some((e: any) => e.id === enqRes.data.enquiry.id),
      'Student user must see their own submitted enquiry'
    );

    // Student user can access Historical Bengaluru Rental Insights
    const histRes = await apiRequest('/api/historical-insights', { token: studentToken });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.data.totalCount, 879);
  });

  await t.test('4. Student normal user can access Compare and Recommendations across all categories', async () => {
    const resProp = catalogProps.find((p) => p.category === 'Residential')!;
    const comProp = catalogProps.find((p) => p.category === 'Commercial')!;
    const studentPrefs = derivePreferencesFromUser(studentUser, DEFAULT_PREFERENCES);

    // ComparePage works for Student user comparing Residential + Commercial properties
    const compareHtml = renderToStaticMarkup(
      React.createElement(ComparePage, {
        properties: catalogProps,
        compareIds: [resProp.id, comProp.id],
        onRemoveFromCompare: () => {},
        onClearCompare: () => {},
        onAddToCompare: () => {},
        preferences: studentPrefs,
        onSelectProperty: () => {},
      })
    );
    assert.ok(htmlIncludes(compareHtml, resProp.name));
    assert.ok(htmlIncludes(compareHtml, comProp.name));
    assert.ok(compareHtml.includes('MCDA Suitability Score'));

    // Student persona defaults to Student PG, but user can freely override category to Residential or Commercial
    assert.equal(studentPrefs.preferredCategory, 'Student PG');

    const residentialOverride = {
      ...studentPrefs,
      preferredCategory: 'Residential' as const,
      targetLocality: 'All Localities',
      maxBudget: 75000,
      requiredAmenities: [],
      requiresMetro: false,
    };
    const resEval = evaluateRecommendations(catalogProps, residentialOverride);
    assert.ok(resEval.exactMatches.length > 0, 'Student user can run Residential MCDA recommendations');
    assert.ok(
      resEval.exactMatches.every((r) => r.property.category === 'Residential'),
      'Overridden Residential recommendation returns Residential listings'
    );

    const commercialOverride = {
      ...studentPrefs,
      preferredCategory: 'Commercial' as const,
      targetLocality: 'All Localities',
      maxBudget: 180000,
      requiredAmenities: [],
      requiresMetro: false,
    };
    const comEval = evaluateRecommendations(catalogProps, commercialOverride);
    assert.ok(comEval.exactMatches.length > 0, 'Student user can run Commercial MCDA recommendations');
    assert.ok(
      comEval.exactMatches.every((r) => r.property.category === 'Commercial'),
      'Overridden Commercial recommendation returns Commercial listings'
    );

    const wizardHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: catalogProps,
        preferences: studentPrefs,
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(wizardHtml.includes('Residential'));
    assert.ok(wizardHtml.includes('Commercial'));
    assert.ok(wizardHtml.includes('Student PG'));
  });

  await t.test('5. Student persona does not restrict UI navigation or HomePage catalog access', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomePage, {
        properties: catalogProps,
        user: studentUser,
        onNavigate: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(homeHtml.includes('Residential Search'));
    assert.ok(homeHtml.includes('Commercial Search'));
    assert.ok(homeHtml.includes('PG &amp; Student Housing'));
    assert.ok(homeHtml.includes('Historical Insights'));

    const navHtml = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(Navbar, {
          activeTab: 'home',
          setActiveTab: () => {},
          compareCount: 2,
        })
      )
    );
    assert.ok(navHtml.includes('Search'));
    assert.ok(navHtml.includes('Recommendations'));
    assert.ok(navHtml.includes('Compare'));
    assert.ok(navHtml.includes('Map View'));
    assert.ok(navHtml.includes('Analytics'));
    assert.ok(navHtml.includes('Historical Insights'));
  });

  await t.test('6. Owner-only and Admin-only permissions remain strictly protected', async () => {
    // Student user (role: 'user') MUST receive 403 on all owner/admin endpoints
    const managePropsRes = await apiRequest('/api/manage/properties', { token: studentToken });
    assert.equal(managePropsRes.status, 403);

    const createPropRes = await apiRequest('/api/properties', {
      method: 'POST',
      token: studentToken,
      body: { name: 'Unauthorized Listing' },
    });
    assert.equal(createPropRes.status, 403);

    const manageEnqRes = await apiRequest('/api/manage/enquiries', { token: studentToken });
    assert.equal(manageEnqRes.status, 403);

    // Admin-only routes MUST return 403 for both Student user and Owner user
    for (const token of [studentToken, ownerToken]) {
      const adminUsersRes = await apiRequest('/api/admin/users', { token });
      assert.equal(adminUsersRes.status, 403);

      const verifyRes = await apiRequest('/api/properties/PROP-BLR-001/verify', {
        method: 'PATCH',
        token,
        body: { decision: 'approve' },
      });
      assert.equal(verifyRes.status, 403);

      const resetRes = await apiRequest('/api/properties/reset-demo', {
        method: 'POST',
        token,
      });
      assert.equal(resetRes.status, 403);

      const sqlRes = await apiRequest('/api/admin/db/migration-sql', { token });
      assert.equal(sqlRes.status, 403);
    }

    // ProtectedView renders gate screen when loading/unauthenticated (no unauthorized leakage)
    const gateHtml = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(ProtectedView, {
          allowedRoles: ['owner', 'admin'],
          sectionName: 'Property Data Management',
          sectionDescription: 'Restricted',
          onNavigate: () => {},
          children: React.createElement('div', null, 'SECRET_ADMIN_CONTENT'),
        })
      )
    );
    assert.ok(!gateHtml.includes('SECRET_ADMIN_CONTENT'));
  });
});
