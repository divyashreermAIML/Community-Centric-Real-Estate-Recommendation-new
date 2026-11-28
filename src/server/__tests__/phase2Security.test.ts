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
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-INVITE-PHASE2';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import {
  checkSupabaseReady,
  getSupabaseAdmin,
  getSupabasePublic,
} from '../supabaseClient.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import {
  getDatasetCounts,
  getPropertySourceInfo,
  isVerifiedProperty,
} from '../../utils/propertySource.ts';
import { rankProperties } from '../../utils/recommendationEngine.ts';

let server: http.Server;
let closeSessionStore: (() => Promise<void>) | undefined;
let baseUrl = '';

const FILES_TO_SNAPSHOT = [
  'users.json',
  'properties.json',
  'verification_logs.json',
  'enquiries.json',
  'feedback.json',
  'sessions.json',
];
const fileSnapshots = new Map<string, string | null>();
const createdSupabaseUserIds: string[] = [];
const createdSupabasePropertyIds: string[] = [];

function extractRawSetCookies(res: globalThis.Response): string[] {
  const headersAny = res.headers as unknown as {
    getSetCookie?: () => string[];
  };
  return typeof headersAny.getSetCookie === 'function'
    ? headersAny.getSetCookie()
    : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie') as string]
      : [];
}

function extractCookiePairs(res: globalThis.Response): string[] {
  return extractRawSetCookies(res)
    .map((raw) => raw.split(';')[0]?.trim())
    .filter(Boolean);
}

async function apiRequest(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
    targetBaseUrl?: string;
  } = {}
): Promise<{
  status: number;
  data: any;
  cookies: string[];
  rawSetCookies: string[];
  headers: globalThis.Headers;
}> {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token && !headers.Authorization) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie && !headers.Cookie) {
    headers.Cookie = options.cookie;
  }

  const res = await fetch(`${options.targetBaseUrl || baseUrl}${endpoint}`, {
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
  const rawSetCookies = extractRawSetCookies(res);
  const cookies = rawSetCookies.map((raw) => raw.split(';')[0]?.trim()).filter(Boolean);
  return { status: res.status, data, cookies, rawSetCookies, headers: res.headers };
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

  // Clean up test records if live Supabase was used
  const dbReady = await checkSupabaseReady();
  if (dbReady.configured && dbReady.schemaReady) {
    const admin = getSupabaseAdmin();
    if (admin) {
      if (createdSupabasePropertyIds.length > 0) {
        await admin.from('properties').delete().in('id', createdSupabasePropertyIds);
      }
      if (createdSupabaseUserIds.length > 0) {
        await admin.from('users').delete().in('id', createdSupabaseUserIds);
      }
    }
  }

  // Restore local data files cleanly
  for (const [filePath, previousContent] of fileSnapshots.entries()) {
    if (previousContent === null) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      fs.writeFileSync(filePath, previousContent, { mode: 0o600 });
    }
  }
});

test('Phase 2 Security & Visibility Suite', async (t) => {
  const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let userToken = '';
  let ownerAToken = '';
  let ownerAId = '';
  let ownerBToken = '';
  let adminToken = '';
  let adminId = '';
  let ownerAPropertyId = '';

  await t.test('1. Register test user, owner A, owner B, and admin safely', async () => {
    // Reject admin registration with bad invite code
    const badAdmin = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Fake Admin',
        email: `fakeadmin-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: 'WRONG-CODE',
      },
    });
    assert.equal(badAdmin.status, 403);

    // Regular user
    const userRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Regular Seeker',
        email: `user-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'user',
      },
    });
    assert.equal(userRes.status, 201);
    userToken = userRes.data.sessionToken;
    createdSupabaseUserIds.push(userRes.data.user.id);

    // Owner A
    const ownerARes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Owner Alpha',
        email: `ownera-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
      },
    });
    assert.equal(ownerARes.status, 201);
    ownerAToken = ownerARes.data.sessionToken;
    ownerAId = ownerARes.data.user.id;
    createdSupabaseUserIds.push(ownerAId);

    // Owner B
    const ownerBRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Owner Beta',
        email: `ownerb-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
      },
    });
    assert.equal(ownerBRes.status, 201);
    ownerBToken = ownerBRes.data.sessionToken;
    createdSupabaseUserIds.push(ownerBRes.data.user.id);

    // Admin
    const adminRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Platform Admin',
        email: `admin-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: process.env.ADMIN_INVITE_CODE,
      },
    });
    assert.equal(adminRes.status, 201);
    adminToken = adminRes.data.sessionToken;
    adminId = adminRes.data.user.id;
    createdSupabaseUserIds.push(adminId);
  });

  await t.test('2. Unauthorized & role escalation checks', async () => {
    // Unauthenticated blocked from private routes
    const unauthManage = await apiRequest('/api/manage/properties');
    assert.equal(unauthManage.status, 401);

    const unauthCreate = await apiRequest('/api/properties', {
      method: 'POST',
      body: { name: 'Unauthorized Place' },
    });
    assert.equal(unauthCreate.status, 401);

    const unauthUsers = await apiRequest('/api/admin/users');
    assert.equal(unauthUsers.status, 401);

    // Regular user blocked from owner/admin endpoints
    const userManage = await apiRequest('/api/manage/properties', { token: userToken });
    assert.equal(userManage.status, 403);

    const userCreate = await apiRequest('/api/properties', {
      method: 'POST',
      token: userToken,
      body: { name: 'User Cannot Create' },
    });
    assert.equal(userCreate.status, 403);

    const userVerify = await apiRequest('/api/properties/PROP-BLR-004/verify', {
      method: 'PATCH',
      token: userToken,
      body: { decision: 'approve' },
    });
    assert.equal(userVerify.status, 403);

    // Prevent user self-promotion to admin via profile update
    const escalateProfile = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token: userToken,
      body: { fullName: 'Regular Seeker', role: 'admin', isVerified: true },
    });
    assert.equal(escalateProfile.status, 403);

    // Prevent admin from modifying their own role
    const adminSelfRole = await apiRequest(`/api/admin/users/${adminId}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'user' },
    });
    assert.equal(adminSelfRole.status, 403);
  });

  await t.test('3. Public listing visibility excludes PROP-BLR-004 and PROP-BLR-009', async () => {
    const publicRes = await apiRequest('/api/properties');
    assert.equal(publicRes.status, 200);
    const ids = (publicRes.data.properties as any[]).map((p) => p.id);

    assert.ok(ids.includes('PROP-BLR-001'), 'PROP-BLR-001 should be publicly visible');
    assert.ok(!ids.includes('PROP-BLR-004'), 'PROP-BLR-004 must stay hidden while pending');
    assert.ok(!ids.includes('PROP-BLR-009'), 'PROP-BLR-009 must stay hidden while pending');

    for (const p of publicRes.data.properties as any[]) {
      assert.equal(p.approvalStatus, 'approved');
      assert.equal(p.isPublished, true);
      assert.equal(p.isPrivate, false);
    }

    const detail004 = await apiRequest('/api/properties/PROP-BLR-004');
    assert.equal(detail004.status, 404);

    const detail009 = await apiRequest('/api/properties/PROP-BLR-009');
    assert.equal(detail009.status, 404);
  });

  await t.test('4. Owner isolation & prevention of owner self-approval', async () => {
    // Owner A tries creating with forced approved/published flags — backend must override to pending
    const createRes = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerAToken,
      body: {
        name: `Owner Alpha Loft ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: '100 Feet Road, Indiranagar, Bengaluru',
        rent: 28000,
        deposit: 56000,
        distance: 0.8,
        nearestHub: 'Indiranagar Metro Station',
        amenities: ['High-Speed WiFi', 'Power Backup'],
        transport: {
          metroConnectivity: true,
          nearestMetroStation: 'Indiranagar',
          distanceToMetroKm: 0.6,
          busStopProximity: '150m',
          cabsAvailability: 'High',
        },
        communityScore: 88,
        verificationStatus: 'Verified',
        approvalStatus: 'approved',
        isPublished: true,
        specs: {
          areaSqFt: 950,
          occupancyOrType: '2 BHK Apartment',
          furnishing: 'Semi-Furnished',
        },
      },
    });

    assert.equal(createRes.status, 201);
    const createdProp = createRes.data.property;
    ownerAPropertyId = createdProp.id;
    createdSupabasePropertyIds.push(ownerAPropertyId);

    assert.equal(createdProp.ownerId, ownerAId);
    assert.equal(createdProp.approvalStatus, 'pending');
    assert.equal(createdProp.isPublished, false);
    assert.equal(createdProp.verificationStatus, 'Pending Audit');

    // Public search must NOT see Owner A's pending listing
    const publicRes = await apiRequest('/api/properties');
    assert.ok(
      !(publicRes.data.properties as any[]).some((p) => p.id === ownerAPropertyId),
      'Pending owner listing must not appear in public search'
    );

    // Owner A sees their own listing
    const ownerAManage = await apiRequest('/api/manage/properties', { token: ownerAToken });
    assert.equal(ownerAManage.status, 200);
    assert.ok((ownerAManage.data.properties as any[]).some((p) => p.id === ownerAPropertyId));
    assert.ok(
      (ownerAManage.data.properties as any[]).every((p) => p.ownerId === ownerAId),
      'Owner A must only see own listings'
    );

    // Owner B does NOT see Owner A's listing
    const ownerBManage = await apiRequest('/api/manage/properties', { token: ownerBToken });
    assert.equal(ownerBManage.status, 200);
    assert.ok(
      !(ownerBManage.data.properties as any[]).some((p) => p.id === ownerAPropertyId),
      'Owner B must not see Owner A listings'
    );

    // Owner B cannot update or delete Owner A's listing
    const ownerBEdit = await apiRequest(`/api/properties/${ownerAPropertyId}`, {
      method: 'PATCH',
      token: ownerBToken,
      body: { rent: 10000 },
    });
    assert.equal(ownerBEdit.status, 403);

    const ownerBDelete = await apiRequest(`/api/properties/${ownerAPropertyId}`, {
      method: 'DELETE',
      token: ownerBToken,
    });
    assert.equal(ownerBDelete.status, 403);

    // Owner A cannot self-approve via PATCH or verify endpoint
    const ownerASelfApprove = await apiRequest(`/api/properties/${ownerAPropertyId}`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { approvalStatus: 'approved', isPublished: true },
    });
    assert.equal(ownerASelfApprove.status, 403);

    const ownerAVerify = await apiRequest(`/api/properties/${ownerAPropertyId}/verify`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { decision: 'approve' },
    });
    assert.equal(ownerAVerify.status, 403);
  });

  await t.test('5. Admin sees pending listings, approves, logs audit, and controls visibility', async () => {
    const adminManage = await apiRequest('/api/manage/properties', { token: adminToken });
    assert.equal(adminManage.status, 200);
    const adminIds = (adminManage.data.properties as any[]).map((p) => p.id);

    assert.ok(adminIds.includes('PROP-BLR-004'), 'Admin must see pending PROP-BLR-004');
    assert.ok(adminIds.includes('PROP-BLR-009'), 'Admin must see pending PROP-BLR-009');
    assert.ok(adminIds.includes(ownerAPropertyId), 'Admin must see pending owner listing');

    // Admin approves Owner A's listing
    const approveRes = await apiRequest(`/api/properties/${ownerAPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'approve', notes: 'Approved in Phase 2 verification test' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.property.approvalStatus, 'approved');
    assert.equal(approveRes.data.property.isPublished, true);

    // Audit trail recorded
    const logsRes = await apiRequest(
      `/api/properties/${ownerAPropertyId}/verification-logs`,
      { token: adminToken }
    );
    assert.equal(logsRes.status, 200);
    assert.ok((logsRes.data.logs as any[]).some((l) => l.newApproval === 'approved'));

    // Public search now includes approved listing
    const publicAfterApprove = await apiRequest('/api/properties');
    assert.ok(
      (publicAfterApprove.data.properties as any[]).some((p) => p.id === ownerAPropertyId),
      'Approved listing must appear in public search'
    );

    // Admin rejects Owner A's listing — hides immediately from public search
    const rejectRes = await apiRequest(`/api/properties/${ownerAPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'reject', notes: 'Audit rejected in test' },
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.property.approvalStatus, 'rejected');
    assert.equal(rejectRes.data.property.isPublished, false);

    const publicAfterReject = await apiRequest('/api/properties');
    assert.ok(
      !(publicAfterReject.data.properties as any[]).some((p) => p.id === ownerAPropertyId),
      'Rejected listing must be removed from public search'
    );

    // Clean up test listing as Admin
    const delRes = await apiRequest(`/api/properties/${ownerAPropertyId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  });

  await t.test('6. Live Supabase RLS verification (runs when Supabase is connected)', async (sub) => {
    const ready = await checkSupabaseReady(true);
    if (!ready.configured || !ready.schemaReady) {
      sub.skip(`Supabase not active in current environment (${ready.reason || 'unconfigured'})`);
      return;
    }

    const pubClient = getSupabasePublic();
    assert.ok(pubClient, 'Publishable Supabase client must exist when configured');

    // Public client must be denied access to users PII
    const { data: pubUsers, error: pubUsersErr } = await pubClient
      .from('users')
      .select('id, email');
    assert.ok(
      pubUsersErr || !pubUsers || pubUsers.length === 0,
      'Publishable client must never read users table'
    );

    // Public client must only see approved + published + non-private properties
    const { data: pubProps, error: pubPropsErr } = await pubClient
      .from('properties')
      .select('id, approval_status, is_published, is_private');
    assert.equal(pubPropsErr, null);
    for (const row of pubProps || []) {
      assert.equal(row.approval_status, 'approved');
      assert.equal(row.is_published, true);
      assert.equal(row.is_private, false);
    }
  });

  await t.test('7. Server-side express-session signed cookie lifecycle & tamper rejection', async () => {
    // Sign in as Owner A without using any Bearer token
    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: {
        email: `ownera-${uniqueSuffix}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(loginRes.status, 200);

    const sessionCookie = loginRes.cookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(sessionCookie, 'Login must issue signed creds.sid cookie');

    // Cookie-only request resolves authenticated user & owner management list
    const meWithCookie = await apiRequest('/api/auth/me', { cookie: sessionCookie });
    assert.equal(meWithCookie.status, 200);
    assert.equal(meWithCookie.data.user?.id, ownerAId);

    const manageWithCookie = await apiRequest('/api/manage/properties', {
      cookie: sessionCookie,
    });
    assert.equal(manageWithCookie.status, 200);

    // Tampered cookie signature must be rejected by express-session
    const tamperedCookie = `${sessionCookie.slice(0, -4)}XXXX`;
    const meTampered = await apiRequest('/api/auth/me', { cookie: tamperedCookie });
    assert.equal(meTampered.status, 200);
    assert.equal(meTampered.data.user, null);

    // Logout destroys session on server store so replaying old cookie fails
    const logoutRes = await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
      headers: { Origin: baseUrl },
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await apiRequest('/api/auth/me', { cookie: sessionCookie });
    assert.equal(meAfterLogout.status, 200);
    assert.equal(meAfterLogout.data.user, null);

    const manageAfterLogout = await apiRequest('/api/manage/properties', {
      cookie: sessionCookie,
    });
    assert.equal(manageAfterLogout.status, 401);
  });

  await t.test('8. Enquiries owner isolation & admin-only DB migration SQL access', async () => {
    // Only admin can read migration SQL
    const userSqlRes = await apiRequest('/api/admin/db/migration-sql', { token: userToken });
    assert.equal(userSqlRes.status, 403);

    const ownerSqlRes = await apiRequest('/api/admin/db/migration-sql', { token: ownerAToken });
    assert.equal(ownerSqlRes.status, 403);

    const adminSqlRes = await apiRequest('/api/admin/db/migration-sql', { token: adminToken });
    assert.equal(adminSqlRes.status, 200);
    assert.ok(String(adminSqlRes.data.sql).includes('CREATE TABLE IF NOT EXISTS public.users'));

    // Create & approve a temporary Owner A listing to test enquiry routing isolation
    const createProp = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerAToken,
      body: {
        name: `Enquiry Target Loft ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: 'Indiranagar 12th Main, Bengaluru',
        rent: 31000,
        deposit: 62000,
        distance: 0.7,
        nearestHub: 'Indiranagar Metro',
        amenities: ['High-Speed WiFi'],
        transport: {
          metroConnectivity: true,
          nearestMetroStation: 'Indiranagar',
          distanceToMetroKm: 0.7,
          busStopProximity: '100m',
          cabsAvailability: 'High',
        },
        communityScore: 86,
        specs: {
          areaSqFt: 1000,
          occupancyOrType: '2 BHK',
          furnishing: 'Semi-Furnished',
        },
      },
    });
    assert.equal(createProp.status, 201);
    const propId = createProp.data.property.id;
    createdSupabasePropertyIds.push(propId);

    const approveProp = await apiRequest(`/api/properties/${propId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'approve', notes: 'Approved for enquiry test' },
    });
    assert.equal(approveProp.status, 200);

    // User submits enquiry to Owner A's published listing
    const enqRes = await apiRequest(`/api/properties/${propId}/enquiries`, {
      method: 'POST',
      token: userToken,
      body: {
        senderName: 'Regular Seeker',
        senderEmail: `user-${uniqueSuffix}@example.com`,
        message: 'Interested in scheduling a visit this Saturday morning.',
      },
    });
    assert.equal(enqRes.status, 201);
    const enquiryId = enqRes.data.enquiry.id;

    // Owner A sees the enquiry and can respond
    const ownerAInbox = await apiRequest('/api/manage/enquiries', { token: ownerAToken });
    assert.equal(ownerAInbox.status, 200);
    assert.ok((ownerAInbox.data.enquiries as any[]).some((e) => e.id === enquiryId));

    // Owner B must NOT see or update Owner A's enquiry
    const ownerBInbox = await apiRequest('/api/manage/enquiries', { token: ownerBToken });
    assert.equal(ownerBInbox.status, 200);
    assert.ok(!(ownerBInbox.data.enquiries as any[]).some((e) => e.id === enquiryId));

    const ownerBPatch = await apiRequest(`/api/enquiries/${enquiryId}`, {
      method: 'PATCH',
      token: ownerBToken,
      body: { status: 'closed' },
    });
    assert.equal(ownerBPatch.status, 403);

    // Owner A marks responded
    const ownerAPatch = await apiRequest(`/api/enquiries/${enquiryId}`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { status: 'responded' },
    });
    assert.equal(ownerAPatch.status, 200);
    assert.equal(ownerAPatch.data.enquiry.status, 'responded');

    // Clean up temporary property
    const delProp = await apiRequest(`/api/properties/${propId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delProp.status, 200);
  });

  await t.test('9. User feedback persistence, owner privacy isolation, and admin moderation', async () => {
    // Unauthenticated users cannot read or submit feedback
    const unauthPost = await apiRequest('/api/feedback', {
      method: 'POST',
      body: { category: 'general', message: 'Anonymous feedback attempt' },
    });
    assert.equal(unauthPost.status, 401);

    const unauthGet = await apiRequest('/api/feedback');
    assert.equal(unauthGet.status, 401);

    // Regular user submits feedback linked to public sample property PROP-BLR-001
    const submitRes = await apiRequest('/api/feedback', {
      method: 'POST',
      token: userToken,
      body: {
        category: 'recommendation_accuracy',
        rating: 5,
        propertyId: 'PROP-BLR-001',
        message: 'Very accurate commute scoring and clear verification metadata.',
      },
    });
    assert.equal(submitRes.status, 201);
    const feedbackId = submitRes.data.feedback.id;
    assert.ok(feedbackId);
    assert.equal(submitRes.data.feedback.status, 'submitted');

    // Submitting user can read their own feedback
    const userListRes = await apiRequest('/api/feedback', { token: userToken });
    assert.equal(userListRes.status, 200);
    assert.ok((userListRes.data.feedback as any[]).some((f) => f.id === feedbackId));

    // Another non-admin user (Owner B) MUST NOT read Regular User's private feedback
    const ownerBListRes = await apiRequest('/api/feedback', { token: ownerBToken });
    assert.equal(ownerBListRes.status, 200);
    assert.ok(
      !(ownerBListRes.data.feedback as any[]).some((f) => f.id === feedbackId),
      'Non-admin users must not see other users private feedback'
    );

    // Non-admin user cannot moderate feedback
    const ownerBPatch = await apiRequest(`/api/feedback/${feedbackId}`, {
      method: 'PATCH',
      token: ownerBToken,
      body: { status: 'resolved', adminNotes: 'Unauthorized review' },
    });
    assert.equal(ownerBPatch.status, 403);

    // Admin can view all feedback and update moderation status & notes
    const adminListRes = await apiRequest('/api/feedback', { token: adminToken });
    assert.equal(adminListRes.status, 200);
    assert.ok((adminListRes.data.feedback as any[]).some((f) => f.id === feedbackId));

    const adminPatch = await apiRequest(`/api/feedback/${feedbackId}`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        status: 'resolved',
        adminNotes: 'Reviewed and confirmed MCDA calibration is aligned.',
      },
    });
    assert.equal(adminPatch.status, 200);
    assert.equal(adminPatch.data.feedback.status, 'resolved');
    assert.equal(
      adminPatch.data.feedback.adminNotes,
      'Reviewed and confirmed MCDA calibration is aligned.'
    );
  });

  await t.test('10. CSRF protection validates Origin/Referer across POST, PATCH, and DELETE', async () => {
    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      headers: { Origin: baseUrl },
      body: {
        email: `ownera-${uniqueSuffix}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(loginRes.status, 200);
    const sessionCookie = loginRes.cookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(sessionCookie);

    // Reject cross-origin POST, PATCH, and DELETE
    const evilPost = await apiRequest('/api/properties', {
      method: 'POST',
      cookie: sessionCookie,
      headers: { Origin: 'https://evil.example' },
      body: { name: 'Evil CSRF Listing' },
    });
    assert.equal(evilPost.status, 403);

    const evilPatch = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      cookie: sessionCookie,
      headers: { Origin: 'https://evil.example' },
      body: { fullName: 'Hijacked Owner' },
    });
    assert.equal(evilPatch.status, 403);

    const evilDelete = await apiRequest('/api/properties/PROP-BLR-001', {
      method: 'DELETE',
      cookie: sessionCookie,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(evilDelete.status, 403);

    // Reject opaque Origin: null and Sec-Fetch-Site: cross-site
    const nullOrigin = await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
      headers: { Origin: 'null' },
    });
    assert.equal(nullOrigin.status, 403);

    const crossSiteFetch = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      cookie: sessionCookie,
      headers: { Origin: baseUrl, 'Sec-Fetch-Site': 'cross-site' },
      body: { fullName: 'Cross Site Blocked' },
    });
    assert.equal(crossSiteFetch.status, 403);

    // Reject cookie-authenticated state-changing request missing Origin/Referer and X-Requested-With
    const missingOrigin = await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
    });
    assert.equal(missingOrigin.status, 403);

    // Allow valid same-origin cookie request
    const validPatch = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      cookie: sessionCookie,
      headers: { Origin: baseUrl },
      body: { fullName: 'Owner Alpha' },
    });
    assert.equal(validPatch.status, 200);

    // Allow proxied HTTPS origin matching X-Forwarded-Host
    const proxiedPatch = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      cookie: sessionCookie,
      headers: {
        Origin: 'https://app.creds-preview.example',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'app.creds-preview.example',
      },
      body: { fullName: 'Owner Alpha' },
    });
    assert.equal(proxiedPatch.status, 200);

    // Strict iframe Bearer-token request with valid Origin continues to work
    const bearerPatch = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token: ownerAToken,
      headers: { Origin: baseUrl, 'X-Requested-With': 'XMLHttpRequest' },
      body: { fullName: 'Owner Alpha' },
    });
    assert.equal(bearerPatch.status, 200);

    // Clean logout with valid Origin
    const cleanLogout = await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: sessionCookie,
      headers: { Origin: baseUrl },
    });
    assert.equal(cleanLogout.status, 200);
  });

  await t.test('11. Session cookie creds.sid enforces HttpOnly, SameSite, Secure, and Partitioned', async () => {
    // Local HTTP login uses HttpOnly + SameSite=Lax without Secure/Partitioned
    const httpLogin = await apiRequest('/api/auth/login', {
      method: 'POST',
      headers: { Origin: baseUrl },
      body: {
        email: `ownera-${uniqueSuffix}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(httpLogin.status, 200);
    const httpSidCookie = httpLogin.rawSetCookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(httpSidCookie, 'HTTP login must set creds.sid');
    assert.match(httpSidCookie, /HttpOnly/i);
    assert.match(httpSidCookie, /SameSite=Lax/i);

    const httpPair = httpSidCookie.split(';')[0]!;
    await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: httpPair,
      headers: { Origin: baseUrl },
    });

    // HTTPS proxy login (iframe deployment) must set HttpOnly, Secure, SameSite=None, Partitioned
    const httpsLogin = await apiRequest('/api/auth/login', {
      method: 'POST',
      headers: {
        Origin: 'https://app.creds-preview.example',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'app.creds-preview.example',
      },
      body: {
        email: `ownera-${uniqueSuffix}@example.com`,
        password: 'Password123!',
      },
    });
    assert.equal(httpsLogin.status, 200);
    const httpsSidCookie = httpsLogin.rawSetCookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(httpsSidCookie, 'HTTPS login must set creds.sid');
    assert.match(httpsSidCookie, /HttpOnly/i);
    assert.match(httpsSidCookie, /Secure/i);
    assert.match(httpsSidCookie, /SameSite=None/i);
    assert.match(httpsSidCookie, /Partitioned/i);

    const httpsPair = httpsSidCookie.split(';')[0]!;
    const httpsLogout = await apiRequest('/api/auth/logout', {
      method: 'POST',
      cookie: httpsPair,
      headers: {
        Origin: 'https://app.creds-preview.example',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'app.creds-preview.example',
      },
    });
    assert.equal(httpsLogout.status, 200);
    const clearedSidCookie = httpsLogout.rawSetCookies.find((c) => c.startsWith('creds.sid='));
    assert.ok(clearedSidCookie, 'HTTPS logout must clear creds.sid');
    assert.match(clearedSidCookie, /Secure/i);
    assert.match(clearedSidCookie, /SameSite=None/i);
    assert.match(clearedSidCookie, /Partitioned/i);
  });

  await t.test('12. Owner self-registration keeps owners unverified and forces listings pending', async () => {
    const newOwnerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      headers: { Origin: baseUrl },
      body: {
        fullName: 'Unverified New Owner',
        email: `unverified-owner-${uniqueSuffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
        isVerified: true,
      },
    });
    assert.equal(newOwnerRes.status, 201);
    assert.equal(newOwnerRes.data.user.role, 'owner');
    assert.equal(newOwnerRes.data.user.isVerified, false);
    const newOwnerToken = newOwnerRes.data.sessionToken;
    createdSupabaseUserIds.push(newOwnerRes.data.user.id);

    const listingRes = await apiRequest('/api/properties', {
      method: 'POST',
      token: newOwnerToken,
      headers: { Origin: baseUrl },
      body: {
        name: `Unverified Owner Attempt ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Koramangala',
        location: '80 Feet Road, Koramangala, Bengaluru',
        rent: 24000,
        deposit: 48000,
        distance: 1.1,
        nearestHub: 'Sony World Junction',
        amenities: ['High-Speed WiFi'],
        transport: {
          metroConnectivity: false,
          busStopProximity: '150m',
          cabsAvailability: 'High',
        },
        communityScore: 84,
        approvalStatus: 'approved',
        isPublished: true,
        verificationStatus: 'Verified',
        specs: {
          areaSqFt: 820,
          occupancyOrType: '2 BHK',
          furnishing: 'Semi-Furnished',
        },
      },
    });
    assert.equal(listingRes.status, 201);
    const propId = listingRes.data.property.id;
    createdSupabasePropertyIds.push(propId);
    assert.equal(listingRes.data.property.approvalStatus, 'pending');
    assert.equal(listingRes.data.property.isPublished, false);
    assert.equal(listingRes.data.property.verificationStatus, 'Pending Audit');

    // Editing by unverified owner must keep it pending & unpublished
    const editRes = await apiRequest(`/api/properties/${propId}`, {
      method: 'PATCH',
      token: newOwnerToken,
      headers: { Origin: baseUrl },
      body: { rent: 25000 },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.property.approvalStatus, 'pending');
    assert.equal(editRes.data.property.isPublished, false);

    // Confirm excluded from public catalog
    const publicList = await apiRequest('/api/properties');
    assert.equal(publicList.status, 200);
    assert.ok(!(publicList.data.properties as any[]).some((p) => p.id === propId));

    // Clean up test listing as Admin
    const delRes = await apiRequest(`/api/properties/${propId}`, {
      method: 'DELETE',
      token: adminToken,
      headers: { Origin: baseUrl },
    });
    assert.equal(delRes.status, 200);
  });

  await t.test('13. Rate limiting returns HTTP 429 on login, register, and enquiry floods', async () => {
    const { createApp } = await import('../../../server.ts');
    const isolatedApp = await createApp({ skipFrontendMiddleware: true });
    const closeIsolatedStore = isolatedApp.locals.closeSessionStore as
      | (() => Promise<void>)
      | undefined;

    let isolatedServer: http.Server | null = null;
    let isolatedBaseUrl = '';

    await new Promise<void>((resolve) => {
      isolatedServer = isolatedApp.listen(0, '127.0.0.1', () => {
        const addr = isolatedServer!.address();
        if (addr && typeof addr !== 'string') {
          isolatedBaseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    try {
      // Login limiter: 15 allowed, 16th returns 429
      for (let i = 1; i <= 15; i += 1) {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          targetBaseUrl: isolatedBaseUrl,
          headers: { Origin: isolatedBaseUrl },
          body: { email: `flood-${uniqueSuffix}@example.com`, password: 'WrongPassword1!' },
        });
        assert.equal(res.status, 401, `Login attempt ${i} should not be rate-limited yet`);
        assert.equal(res.headers.get('RateLimit-Limit'), '15');
      }
      const blockedLogin = await apiRequest('/api/auth/login', {
        method: 'POST',
        targetBaseUrl: isolatedBaseUrl,
        headers: { Origin: isolatedBaseUrl },
        body: { email: `flood-${uniqueSuffix}@example.com`, password: 'WrongPassword1!' },
      });
      assert.equal(blockedLogin.status, 429);
      assert.ok(blockedLogin.headers.get('Retry-After'));
      assert.match(String(blockedLogin.data.error), /too many/i);

      // Register limiter: 10 allowed, 11th returns 429
      for (let i = 1; i <= 10; i += 1) {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          targetBaseUrl: isolatedBaseUrl,
          headers: { Origin: isolatedBaseUrl },
          body: { fullName: 'X', email: 'invalid-email', password: 'short' },
        });
        assert.equal(res.status, 400, `Register attempt ${i} should reach validation cleanly`);
      }
      const blockedRegister = await apiRequest('/api/auth/register', {
        method: 'POST',
        targetBaseUrl: isolatedBaseUrl,
        headers: { Origin: isolatedBaseUrl },
        body: { fullName: 'X', email: 'invalid-email', password: 'short' },
      });
      assert.equal(blockedRegister.status, 429);
      assert.ok(blockedRegister.headers.get('Retry-After'));

      // Enquiry limiter: 10 allowed, 11th returns 429
      for (let i = 1; i <= 10; i += 1) {
        const res = await apiRequest('/api/properties/PROP-BLR-001/enquiries', {
          method: 'POST',
          targetBaseUrl: isolatedBaseUrl,
          headers: { Origin: isolatedBaseUrl },
          body: { senderName: '', senderEmail: '', message: '' },
        });
        assert.equal(res.status, 400, `Enquiry attempt ${i} should reach validation cleanly`);
      }
      const blockedEnquiry = await apiRequest('/api/properties/PROP-BLR-001/enquiries', {
        method: 'POST',
        targetBaseUrl: isolatedBaseUrl,
        headers: { Origin: isolatedBaseUrl },
        body: { senderName: '', senderEmail: '', message: '' },
      });
      assert.equal(blockedEnquiry.status, 429);
      assert.ok(blockedEnquiry.headers.get('Retry-After'));
    } finally {
      if (isolatedServer) {
        (isolatedServer as http.Server).closeAllConnections?.();
        await new Promise<void>((resolve) =>
          (isolatedServer as http.Server).close(() => resolve())
        );
      }
      await closeIsolatedStore?.();
    }
  });

  await t.test('14. Provenance metadata, sample-vs-verified guardrails, and RBAC provenance restrictions', async () => {
    // All 13 sample Bengaluru records must explicitly carry sample provenance and never claim Verified
    assert.equal(INITIAL_PROPERTIES.length, 13);
    for (const sampleProp of INITIAL_PROPERTIES) {
      assert.equal(sampleProp.isSample, true, `${sampleProp.id} must have isSample=true`);
      assert.equal(sampleProp.dataSourceType, 'sample', `${sampleProp.id} must use sample dataSourceType`);
      assert.equal(sampleProp.sourceDetails?.sourceCategory, 'sample_dataset');
      assert.notEqual(sampleProp.verificationStatus, 'Verified');
      assert.equal(isVerifiedProperty(sampleProp), false);
    }

    // Owner cannot assign verified_source or sample_dataset provenance or isSample=true
    const ownerVerifiedSrcAttempt = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerAToken,
      headers: { Origin: baseUrl },
      body: {
        name: `Owner Verified Spoof ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: '100 Feet Road, Indiranagar',
        rent: 26000,
        nearestHub: 'Indiranagar Metro',
        communityScore: 85,
        sourceDetails: { sourceCategory: 'verified_source', sourceName: 'Fake Registry' },
        specs: { areaSqFt: 850, occupancyOrType: '2 BHK', furnishing: 'Semi-Furnished' },
        transport: { metroConnectivity: true, busStopProximity: '100m', cabsAvailability: 'High' },
      },
    });
    assert.equal(ownerVerifiedSrcAttempt.status, 403);

    const ownerSampleAttempt = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerAToken,
      headers: { Origin: baseUrl },
      body: {
        name: `Owner Sample Spoof ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: '100 Feet Road, Indiranagar',
        rent: 26000,
        nearestHub: 'Indiranagar Metro',
        communityScore: 85,
        isSample: true,
        sourceDetails: { sourceCategory: 'sample_dataset' },
        specs: { areaSqFt: 850, occupancyOrType: '2 BHK', furnishing: 'Semi-Furnished' },
        transport: { metroConnectivity: true, busStopProximity: '100m', cabsAvailability: 'High' },
      },
    });
    assert.equal(ownerSampleAttempt.status, 403);

    // Owner creates an agent_submitted listing with valid provenance & RERA metadata
    const agentCreate = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerAToken,
      headers: { Origin: baseUrl },
      body: {
        name: `Indiranagar Provenance Loft ${uniqueSuffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: '12th Main, Indiranagar, Bengaluru',
        rent: 33000,
        deposit: 66000,
        distance: 0.9,
        nearestHub: 'Indiranagar Metro',
        amenities: ['High-Speed WiFi', 'Power Backup'],
        transport: {
          metroConnectivity: true,
          nearestMetroStation: 'Indiranagar',
          distanceToMetroKm: 0.7,
          busStopProximity: '120m',
          cabsAvailability: 'High',
        },
        communityScore: 87,
        sourceDetails: {
          sourceCategory: 'agent_submitted',
          sourceName: 'Bengaluru Prime Realty Advisors',
          referenceOrReraId: 'PRM/KA/RERA/1251/446/AG/000123',
          sourceUrl: 'https://rera.karnataka.gov.in/',
        },
        specs: { areaSqFt: 1100, occupancyOrType: '2 BHK', furnishing: 'Semi-Furnished' },
      },
    });
    assert.equal(agentCreate.status, 201);
    const createdProp = agentCreate.data.property;
    createdSupabasePropertyIds.push(createdProp.id);

    assert.equal(createdProp.isSample, false);
    assert.equal(createdProp.approvalStatus, 'pending');
    assert.equal(createdProp.isPublished, false);
    assert.equal(createdProp.verificationStatus, 'Pending Audit');
    assert.equal(createdProp.sourceDetails?.sourceCategory, 'agent_submitted');
    assert.equal(createdProp.sourceDetails?.sourceName, 'Bengaluru Prime Realty Advisors');
    assert.equal(createdProp.sourceDetails?.referenceOrReraId, 'PRM/KA/RERA/1251/446/AG/000123');
    assert.equal(createdProp.sourceDetails?.sourceUrl, 'https://rera.karnataka.gov.in/');
    assert.ok(createdProp.sourceDetails?.lastUpdatedAt);
    assert.equal(createdProp.sourceDetails?.lastVerifiedAt, undefined);

    // Owner cannot escalate existing listing sourceCategory via PATCH
    const escalatePatch = await apiRequest(`/api/properties/${createdProp.id}`, {
      method: 'PATCH',
      token: ownerAToken,
      headers: { Origin: baseUrl },
      body: {
        sourceDetails: { sourceCategory: 'verified_source' },
      },
    });
    assert.equal(escalatePatch.status, 403);

    // Admin CANNOT label a sample listing as Verified real-world listing
    const sampleVerifyBlock = await apiRequest('/api/properties/PROP-BLR-001/verify', {
      method: 'PATCH',
      token: adminToken,
      headers: { Origin: baseUrl },
      body: { decision: 'approve', verificationStatus: 'Verified' },
    });
    assert.equal(sampleVerifyBlock.status, 400);

    const samplePatchBlock = await apiRequest('/api/properties/PROP-BLR-001', {
      method: 'PATCH',
      token: adminToken,
      headers: { Origin: baseUrl },
      body: { verificationStatus: 'Verified' },
    });
    assert.equal(samplePatchBlock.status, 400);

    // Admin approves real listing -> sets Verified + lastVerifiedAt while keeping agent_submitted provenance
    const approveReal = await apiRequest(`/api/properties/${createdProp.id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      headers: { Origin: baseUrl },
      body: {
        decision: 'approve',
        verificationStatus: 'Verified',
        notes: 'RERA registration checked and confirmed.',
      },
    });
    assert.equal(approveReal.status, 200);
    const verifiedProp = approveReal.data.property;
    assert.equal(verifiedProp.verificationStatus, 'Verified');
    assert.equal(verifiedProp.approvalStatus, 'approved');
    assert.equal(verifiedProp.isPublished, true);
    assert.equal(verifiedProp.isSample, false);
    assert.equal(verifiedProp.sourceDetails?.sourceCategory, 'agent_submitted');
    assert.ok(verifiedProp.sourceDetails?.lastVerifiedAt);

    // Clean up test listing
    const delRes = await apiRequest(`/api/properties/${createdProp.id}`, {
      method: 'DELETE',
      token: adminToken,
      headers: { Origin: baseUrl },
    });
    assert.equal(delRes.status, 200);
  });

  await t.test('15. Dataset counts & MCDA rankProperties enforce sample/verified separation and public approval', () => {
    const counts = getDatasetCounts(INITIAL_PROPERTIES);
    assert.equal(counts.totalCount, 13);
    assert.equal(counts.sampleCount, 13);
    assert.equal(counts.verifiedCount, 0);

    // Even if a sample object carries verificationStatus='Verified', helper refuses to treat it as verified
    const tamperedSample = {
      ...INITIAL_PROPERTIES[0],
      verificationStatus: 'Verified' as const,
      isSample: true,
    };
    assert.equal(isVerifiedProperty(tamperedSample), false);
    assert.equal(getPropertySourceInfo(tamperedSample).verificationTone, 'sample');

    // rankProperties strictly excludes pending/unpublished/private properties
    const privateCopy = { ...INITIAL_PROPERTIES[0], id: 'PROP-TEST-PRIV', isPrivate: true };
    const unpublishedCopy = { ...INITIAL_PROPERTIES[0], id: 'PROP-TEST-UNPUB', isPublished: false };
    const pendingCopy = {
      ...INITIAL_PROPERTIES[0],
      id: 'PROP-TEST-PEND',
      approvalStatus: 'pending' as const,
    };

    const rankedAt150k = rankProperties(
      [...INITIAL_PROPERTIES, privateCopy, unpublishedCopy, pendingCopy],
      {
        userType: 'Working Professional',
        preferredCategory: 'All',
        targetLocality: 'All Localities',
        minBudget: 5000,
        maxBudget: 150000,
        maxDistanceKm: 10,
        requiredAmenities: [],
        requiresMetro: false,
        minCommunityScore: 0,
        weights: { budget: 30, location: 25, amenities: 20, transport: 15, community: 10 },
      }
    );

    const ids150k = new Set(rankedAt150k.map((r) => r.property.id));
    assert.ok(!ids150k.has('PROP-BLR-011'), 'Over-budget ₹180k PROP-BLR-011 must not appear under ₹150k ceiling');
    assert.equal(rankedAt150k.length, 10);

    const ranked = rankProperties(
      [...INITIAL_PROPERTIES, privateCopy, unpublishedCopy, pendingCopy],
      {
        userType: 'Working Professional',
        preferredCategory: 'All',
        targetLocality: 'All Localities',
        minBudget: 5000,
        maxBudget: 200000,
        maxDistanceKm: 10,
        requiredAmenities: [],
        requiresMetro: false,
        minCommunityScore: 0,
        weights: { budget: 30, location: 25, amenities: 20, transport: 15, community: 10 },
      }
    );

    const rankedIds = new Set(ranked.map((r) => r.property.id));
    assert.ok(!rankedIds.has('PROP-BLR-004'), 'Pending PROP-BLR-004 must not enter MCDA results');
    assert.ok(!rankedIds.has('PROP-BLR-009'), 'Pending PROP-BLR-009 must not enter MCDA results');
    assert.ok(!rankedIds.has('PROP-TEST-PRIV'), 'Private listings must not enter MCDA results');
    assert.ok(!rankedIds.has('PROP-TEST-UNPUB'), 'Unpublished listings must not enter MCDA results');
    assert.ok(!rankedIds.has('PROP-TEST-PEND'), 'Pending listings must not enter MCDA results');
    assert.equal(ranked.length, 11);
  });
});

