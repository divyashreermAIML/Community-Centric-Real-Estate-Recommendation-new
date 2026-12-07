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
if (!process.env.ADMIN_INVITE_CODE) {
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-INVITE-MODERATION';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import { checkSupabaseReady, getSupabaseAdmin } from '../supabaseClient.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { processBengaluruDataset, mapBengaluruCsvRowToProperty } from '../bengaluruDataset.ts';
import {
  classifyModerationProperty,
  computeAdminModerationCounts,
  matchesAdminModerationFilters,
  sortPropertiesForAdminModeration,
} from '../../utils/adminModeration.ts';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { ManagementPage } from '../../pages/ManagementPage.tsx';
import type { Property } from '../../types/property.ts';
import type { UserProfile } from '../../types/auth.ts';
import type { VerificationLogItem } from '../../utils/storage.ts';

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
      if (createdSupabasePropertyIds.length > 0) {
        await admin.from('properties').delete().in('id', createdSupabasePropertyIds);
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

test('Admin Moderation Controls, Rejection Reasons, Publication Rules & Safeguards Suite', async (t) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let seekerToken = '';
  let ownerToken = '';
  let secondOwnerToken = '';
  let adminToken = '';
  let adminUser!: UserProfile;
  let ownerUser!: UserProfile;
  let providerPropertyId = '';

  await t.test('Setup: Register seeker, two owners, and admin users', async () => {
    const seekerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Seeker Tester',
        email: `mod-seeker-${suffix}@example.com`,
        password: 'Password123!',
        role: 'user',
      },
    });
    assert.equal(seekerRes.status, 201);
    seekerToken = seekerRes.data.sessionToken;
    createdSupabaseUserIds.push(seekerRes.data.user.id);

    const ownerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Provider Tester',
        email: `mod-owner-${suffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
        organizationOrCollege: 'Koramangala Homes Trust',
      },
    });
    assert.equal(ownerRes.status, 201);
    ownerToken = ownerRes.data.sessionToken;
    ownerUser = ownerRes.data.user;
    createdSupabaseUserIds.push(ownerUser.id);

    const secondOwnerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Unrelated Provider',
        email: `mod-owner2-${suffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
        organizationOrCollege: 'Whitefield Rentals',
      },
    });
    assert.equal(secondOwnerRes.status, 201);
    secondOwnerToken = secondOwnerRes.data.sessionToken;
    createdSupabaseUserIds.push(secondOwnerRes.data.user.id);

    const adminRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Admin Moderator',
        email: `mod-admin-${suffix}@example.com`,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: process.env.ADMIN_INVITE_CODE,
      },
    });
    assert.equal(adminRes.status, 201);
    adminToken = adminRes.data.sessionToken;
    adminUser = adminRes.data.user;
    createdSupabaseUserIds.push(adminUser.id);
  });

  await t.test('1. Pending provider listing creation, RBAC rejection of non-admins, and rejection reason requirement', async () => {
    const createRes = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: `Moderation Test Residency ${suffix}`,
        category: 'Residential',
        locality: 'Koramangala',
        location: '4th Block, Koramangala, Bengaluru',
        rent: 32000,
        deposit: 64000,
        distance: 1.0,
        nearestHub: 'Sony World Junction',
        amenities: ['High-Speed WiFi', 'Power Backup'],
        transport: {
          metroConnectivity: false,
          nearestMetroStation: 'Indiranagar',
          distanceToMetroKm: 3.2,
          busStopProximity: '150m',
          cabsAvailability: 'High',
        },
        communityScore: 86,
        specs: {
          areaSqFt: 1050,
          occupancyOrType: '2 BHK Apartment',
          furnishing: 'Semi-Furnished',
        },
      },
    });
    assert.equal(createRes.status, 201);
    providerPropertyId = createRes.data.property.id;
    createdSupabasePropertyIds.push(providerPropertyId);

    assert.equal(createRes.data.property.approvalStatus, 'pending');
    assert.equal(createRes.data.property.isPublished, false);

    // Unauthenticated & non-admin users are blocked from all verify/publish/unpublish actions
    const unauthApprove = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      body: { decision: 'approve' },
    });
    assert.equal(unauthApprove.status, 401);

    const seekerApprove = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: seekerToken,
      body: { decision: 'approve' },
    });
    assert.equal(seekerApprove.status, 403);

    const ownerApprove = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: ownerToken,
      body: { decision: 'approve' },
    });
    assert.equal(ownerApprove.status, 403);

    const ownerPublish = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: ownerToken,
      body: { decision: 'publish' },
    });
    assert.equal(ownerPublish.status, 403);

    // Admin CANNOT publish an unapproved pending listing directly
    const prematurePublish = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'publish' },
    });
    assert.equal(prematurePublish.status, 400);

    // Admin CANNOT reject without a rejection explanation
    const emptyReject = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'reject', notes: '' },
    });
    assert.equal(emptyReject.status, 400);
    assert.match(String(emptyReject.data.error), /rejection reason/i);
  });

  await t.test('2. Rejecting listing persists rejected status + reason, keeps unpublished, and excludes from public search', async () => {
    const rejectionReason = 'Missing RERA documentation and mismatched street address proof.';
    const rejectRes = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'reject', notes: rejectionReason },
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.property.approvalStatus, 'rejected');
    assert.equal(rejectRes.data.property.isPublished, false);
    assert.equal(rejectRes.data.property.verificationStatus, 'Rejected');
    assert.equal(rejectRes.data.property.sourceDetails?.verificationNotes, rejectionReason);

    // Cannot publish a rejected listing via PATCH or verify/publish
    const publishRejected = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'publish' },
    });
    assert.equal(publishRejected.status, 400);

    const patchPublishRejected = await apiRequest(`/api/properties/${providerPropertyId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isPublished: true },
    });
    assert.equal(patchPublishRejected.status, 400);

    // Public search excludes rejected listing
    const publicList = await apiRequest('/api/properties');
    assert.equal(publicList.status, 200);
    assert.ok(
      !(publicList.data.properties as Property[]).some((p) => p.id === providerPropertyId),
      'Rejected listing must never appear in public search'
    );

    // Audit log preserves rejection note
    const logsRes = await apiRequest(`/api/properties/${providerPropertyId}/verification-logs`, {
      token: adminToken,
    });
    assert.equal(logsRes.status, 200);
    assert.ok(
      (logsRes.data.logs as any[]).some(
        (log) => log.newApproval === 'rejected' && log.notes === rejectionReason
      )
    );
  });

  await t.test('3. Approving pending/rejected provider listing publishes to public search and supports Unpublish/Publish toggle', async () => {
    const approveRes = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        decision: 'approve',
        notes: 'Ownership proof verified and address confirmed.',
        isPublished: true,
      },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.property.approvalStatus, 'approved');
    assert.equal(approveRes.data.property.isPublished, true);
    assert.equal(approveRes.data.property.verificationStatus, 'Verified');

    // Public search includes approved & published listing
    const publicAfterApprove = await apiRequest('/api/properties');
    assert.ok(
      (publicAfterApprove.data.properties as Property[]).some((p) => p.id === providerPropertyId),
      'Approved & published listing must be visible in public search'
    );

    // Admin unpublishes approved listing: keeps approvalStatus=approved while hiding from public search
    const unpublishRes = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        decision: 'unpublish',
        notes: 'Paused temporarily at owner request.',
      },
    });
    assert.equal(unpublishRes.status, 200);
    assert.equal(unpublishRes.data.property.approvalStatus, 'approved');
    assert.equal(unpublishRes.data.property.isPublished, false);

    const publicAfterUnpublish = await apiRequest('/api/properties');
    assert.ok(
      !(publicAfterUnpublish.data.properties as Property[]).some((p) => p.id === providerPropertyId),
      'Unpublished approved listing must be excluded from public search'
    );

    // Admin republishes approved listing
    const republishRes = await apiRequest(`/api/properties/${providerPropertyId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'publish' },
    });
    assert.equal(republishRes.status, 200);
    assert.equal(republishRes.data.property.approvalStatus, 'approved');
    assert.equal(republishRes.data.property.isPublished, true);

    // Clean up test listing
    const delRes = await apiRequest(`/api/properties/${providerPropertyId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  });

  await t.test('4. Safeguards block accidental approval/publication of Historical 2022 CSV and Verified promotion of Sample listings', async () => {
    const adminManageRes = await apiRequest('/api/manage/properties', { token: adminToken });
    assert.equal(adminManageRes.status, 200);
    const managedList = adminManageRes.data.properties as Property[];

    const historicalProp = managedList.find((p) => p.id.startsWith('HIST-BLR-'));
    if (historicalProp) {
      const approveHist = await apiRequest(`/api/properties/${historicalProp.id}/verify`, {
        method: 'PATCH',
        token: adminToken,
        body: { decision: 'approve' },
      });
      assert.equal(approveHist.status, 400);

      const publishHist = await apiRequest(`/api/properties/${historicalProp.id}/verify`, {
        method: 'PATCH',
        token: adminToken,
        body: { decision: 'publish' },
      });
      assert.equal(publishHist.status, 400);

      const patchHist = await apiRequest(`/api/properties/${historicalProp.id}`, {
        method: 'PATCH',
        token: adminToken,
        body: { approvalStatus: 'approved', isPublished: true },
      });
      assert.equal(patchHist.status, 400);
    }

    // Sample listing cannot be marked as Verified real-world property
    const sampleVerifyBlock = await apiRequest('/api/properties/PROP-BLR-004/verify', {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'approve', verificationStatus: 'Verified' },
    });
    assert.equal(sampleVerifyBlock.status, 400);
  });

  await t.test('5. Filter counts, sorting priority, and ManagementPage UI render Actions & status separation', () => {
    const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
    const historicalSlice = cleanedRows.slice(0, 10).map((r) => mapBengaluruCsvRowToProperty(r));

    const pendingProvider: Property = {
      ...INITIAL_PROPERTIES[0],
      id: 'PROP-TEST-PROV-PENDING',
      name: 'Koramangala Provider Pending Flat',
      ownerId: ownerUser.id,
      isSample: false,
      dataSourceType: 'verified',
      verificationStatus: 'Pending Audit',
      approvalStatus: 'pending',
      isPublished: false,
      sourceDetails: {
        sourceCategory: 'owner_submitted',
        sourceName: 'Koramangala Homes Trust',
        submitterType: 'owner',
        lastUpdatedAt: '2026-12-01T10:00:00.000Z',
      },
    };

    const rejectedProvider: Property = {
      ...pendingProvider,
      id: 'PROP-TEST-PROV-REJECTED',
      name: 'Indiranagar Provider Rejected Villa',
      verificationStatus: 'Rejected',
      approvalStatus: 'rejected',
      isPublished: false,
      sourceDetails: {
        sourceCategory: 'owner_submitted',
        sourceName: 'Koramangala Homes Trust',
        submitterType: 'owner',
        verificationNotes: 'Insufficient electricity bill verification.',
        lastUpdatedAt: '2026-12-01T11:00:00.000Z',
      },
    };

    const approvedUnpublished: Property = {
      ...pendingProvider,
      id: 'PROP-TEST-PROV-UNPUB',
      name: 'HSR Approved Paused Studio',
      verificationStatus: 'Verified',
      approvalStatus: 'approved',
      isPublished: false,
    };

    const approvedPublished: Property = {
      ...pendingProvider,
      id: 'PROP-TEST-PROV-PUB',
      name: 'BTM Approved Live Apartment',
      verificationStatus: 'Verified',
      approvalStatus: 'approved',
      isPublished: true,
    };

    const dataset = [
      ...historicalSlice,
      ...INITIAL_PROPERTIES.slice(0, 3), // published samples
      pendingProvider,
      rejectedProvider,
      approvedUnpublished,
      approvedPublished,
    ];

    const counts = computeAdminModerationCounts(dataset);
    assert.equal(counts.historicalCount, 10);
    assert.equal(counts.sampleCount, 3);
    assert.equal(counts.providerPendingCount, 1);
    assert.equal(counts.pendingReviewCount, 1, 'Historical 2022 rows must NOT inflate Pending Review count');
    assert.equal(counts.approvedCount, 5);
    assert.equal(counts.rejectedCount, 1);
    assert.equal(counts.publishedCount, 4);

    // Filter correctness
    const pendingFiltered = dataset.filter((p) => matchesAdminModerationFilters(p, 'pending'));
    assert.deepEqual(
      pendingFiltered.map((p) => p.id),
      ['PROP-TEST-PROV-PENDING']
    );

    const rejectedFiltered = dataset.filter((p) => matchesAdminModerationFilters(p, 'rejected'));
    assert.deepEqual(
      rejectedFiltered.map((p) => p.id),
      ['PROP-TEST-PROV-REJECTED']
    );

    const approvedFiltered = dataset.filter((p) => matchesAdminModerationFilters(p, 'approved'));
    assert.ok(approvedFiltered.some((p) => p.id === approvedUnpublished.id));
    assert.ok(approvedFiltered.some((p) => p.id === approvedPublished.id));
    assert.ok(!approvedFiltered.some((p) => p.id.startsWith('HIST-BLR-')));

    const publishedFiltered = dataset.filter((p) => matchesAdminModerationFilters(p, 'published'));
    assert.ok(publishedFiltered.some((p) => p.id === approvedPublished.id));
    assert.ok(!publishedFiltered.some((p) => p.id === approvedUnpublished.id));

    const unpublishedFiltered = dataset.filter((p) =>
      matchesAdminModerationFilters(p, 'unpublished')
    );
    assert.ok(unpublishedFiltered.some((p) => p.id === approvedUnpublished.id));
    assert.ok(unpublishedFiltered.some((p) => p.id === rejectedProvider.id));
    assert.ok(!unpublishedFiltered.some((p) => p.id === approvedPublished.id));

    // Historical classification never allows Approve/Reject/Publish
    const histClass = classifyModerationProperty(historicalSlice[0]);
    assert.equal(histClass.isHistorical, true);
    assert.equal(histClass.isEligibleForModeration, false);
    assert.equal(histClass.canApprove, false);
    assert.equal(histClass.canReject, false);
    assert.equal(histClass.canTogglePublication, false);

    // Priority sort places pending provider listing FIRST ahead of historical archive
    const sorted = sortPropertiesForAdminModeration(dataset);
    assert.equal(sorted[0].id, 'PROP-TEST-PROV-PENDING');
    assert.ok(sorted[sorted.length - 1].id.startsWith('HIST-BLR-'));

    // SSR render of ManagementPage as Admin shows filters, Actions buttons, and rejection reason
    const adminHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        initialUser: adminUser,
        children: React.createElement(ManagementPage, {
          properties: dataset,
          initialManagedProperties: dataset,
          onPropertiesChanged: () => {},
          onSelectProperty: () => {},
        }),
      })
    );

    assert.ok(adminHtml.includes('All Listings'));
    assert.ok(adminHtml.includes('Pending Review'));
    assert.ok(adminHtml.includes('Approved'));
    assert.ok(adminHtml.includes('Rejected'));
    assert.ok(adminHtml.includes('Published'));
    assert.ok(adminHtml.includes('Unpublished'));
    assert.ok(adminHtml.includes('View Details'));
    assert.ok(adminHtml.includes('Audit History'));
    assert.ok(adminHtml.includes('Approve Listing'));
    assert.ok(adminHtml.includes('Reject Listing'));
    assert.ok(adminHtml.includes('Unpublish'));
    assert.ok(adminHtml.includes('Publish'));
    assert.ok(adminHtml.includes('Historical Archive (Unpublished)'));
    assert.ok(adminHtml.includes('Archive (Read-only)'));
    assert.ok(adminHtml.includes('Insufficient electricity bill verification.'));
  });

  await t.test('6. Verification Audit Trail API: lifecycle events, explicit publication transitions, actor resolution, RBAC isolation & legacy logs', async () => {
    // Create a fresh provider listing for full audit lifecycle testing
    const createRes = await apiRequest('/api/properties', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: `Audit Trail Lifecycle Flat ${suffix}`,
        category: 'Residential',
        locality: 'Indiranagar',
        location: '100 Feet Road, Indiranagar, Bengaluru',
        rent: 36000,
        deposit: 72000,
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
        communityScore: 88,
        specs: {
          areaSqFt: 1120,
          occupancyOrType: '2 BHK Apartment',
          furnishing: 'Semi-Furnished',
        },
      },
    });
    assert.equal(createRes.status, 201);
    const auditPropId: string = createRes.data.property.id;
    createdSupabasePropertyIds.push(auditPropId);

    // Unauthenticated, seeker, and unrelated second owner CANNOT access this property's audit logs
    const unauthLogs = await apiRequest(`/api/properties/${auditPropId}/verification-logs`);
    assert.equal(unauthLogs.status, 401);

    const seekerLogs = await apiRequest(`/api/properties/${auditPropId}/verification-logs`, {
      token: seekerToken,
    });
    assert.equal(seekerLogs.status, 403);

    const otherOwnerLogs = await apiRequest(`/api/properties/${auditPropId}/verification-logs`, {
      token: secondOwnerToken,
    });
    assert.equal(otherOwnerLogs.status, 403);

    // Owner cannot access sample/historical audit logs they do not own
    const ownerSampleLogs = await apiRequest('/api/properties/PROP-BLR-001/verification-logs', {
      token: ownerToken,
    });
    assert.equal(ownerSampleLogs.status, 403);

    // Run full moderation lifecycle:
    // 1. Changes Requested
    const changesRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'changes_requested', notes: 'Please upload clearer floor area details.' },
    });
    assert.equal(changesRes.status, 200);

    // 2. Returned to Pending
    const pendingRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'pending', notes: 'Owner resubmitted measurements; queued for review.' },
    });
    assert.equal(pendingRes.status, 200);

    // 3. Rejected
    const rejectRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'reject', notes: 'Utility bill address did not match Indiranagar block.' },
    });
    assert.equal(rejectRes.status, 200);

    // 4. Approved & Published
    const approveRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        decision: 'approve',
        notes: 'Verified electricity bill and rental agreement.',
        isPublished: true,
      },
    });
    assert.equal(approveRes.status, 200);

    // 5. Unpublished
    const unpubRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'unpublish', notes: 'Owner requested temporary hold during painting.' },
    });
    assert.equal(unpubRes.status, 200);

    // 6. Published again
    const pubRes = await apiRequest(`/api/properties/${auditPropId}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { decision: 'publish', notes: 'Ready for public catalog again.' },
    });
    assert.equal(pubRes.status, 200);

    // Public endpoints MUST NOT expose audit logs or admin account info
    const publicDetail = await apiRequest(`/api/properties/${auditPropId}`);
    assert.equal(publicDetail.status, 200);
    assert.equal(publicDetail.data.property.verificationLogs, undefined);
    assert.equal(publicDetail.data.logs, undefined);

    // Admin fetches audit logs -> sees all 7 events newest-first + actorEmail + explicit publication transitions
    const adminLogsRes = await apiRequest(`/api/properties/${auditPropId}/verification-logs`, {
      token: adminToken,
    });
    assert.equal(adminLogsRes.status, 200);
    const logs = adminLogsRes.data.logs as VerificationLogItem[];
    assert.equal(logs.length, 7);

    // Newest first order check
    assert.deepEqual(
      logs.map((l) => l.eventType),
      [
        'Published',
        'Unpublished',
        'Approved',
        'Rejected',
        'Returned to Pending',
        'Changes Requested',
        'Submitted',
      ]
    );

    // Explicit publication transitions on Publish, Unpublish, Approve, Submitted
    const publishedEvent = logs[0];
    assert.equal(publishedEvent.previousPublished, false);
    assert.equal(publishedEvent.newPublished, true);
    assert.equal(publishedEvent.previousApproval, 'approved');
    assert.equal(publishedEvent.newApproval, 'approved');
    assert.equal(publishedEvent.actorName, 'Admin Moderator');
    assert.equal(publishedEvent.actorRole, 'admin');
    assert.equal(publishedEvent.actorUserId, adminUser.id);
    assert.equal(publishedEvent.actorEmail, adminUser.email);

    const unpublishedEvent = logs[1];
    assert.equal(unpublishedEvent.previousPublished, true);
    assert.equal(unpublishedEvent.newPublished, false);

    const approvedEvent = logs[2];
    assert.equal(approvedEvent.previousApproval, 'rejected');
    assert.equal(approvedEvent.newApproval, 'approved');
    assert.equal(approvedEvent.previousStatus, 'Rejected');
    assert.equal(approvedEvent.newStatus, 'Verified');
    assert.equal(approvedEvent.previousPublished, false);
    assert.equal(approvedEvent.newPublished, true);

    const submittedEvent = logs[6];
    assert.equal(submittedEvent.actorName, 'Provider Tester');
    assert.equal(submittedEvent.actorRole, 'owner');
    assert.equal(submittedEvent.actorUserId, ownerUser.id);
    assert.equal(submittedEvent.previousPublished, null);
    assert.equal(submittedEvent.newPublished, false);

    // Owner viewing their OWN property logs sees actorName/role/userId WITHOUT admin email PII
    const ownerLogsRes = await apiRequest(`/api/properties/${auditPropId}/verification-logs`, {
      token: ownerToken,
    });
    assert.equal(ownerLogsRes.status, 200);
    const ownerLogs = ownerLogsRes.data.logs as VerificationLogItem[];
    assert.equal(ownerLogs.length, 7);
    assert.equal(ownerLogs[0].actorName, 'Admin Moderator');
    assert.equal(ownerLogs[0].actorRole, 'admin');
    assert.equal(ownerLogs[0].actorEmail, undefined, 'Non-admin callers must not receive actorEmail');

    // Legacy log readability: inject a legacy log row without previousPublished/newPublished into local file when in local mode
    const dataDir = resolveWritableDataDir();
    const dbReady = await checkSupabaseReady();
    if (dataDir && !(dbReady.configured && dbReady.schemaReady)) {
      const logsFile = path.join(dataDir, 'verification_logs.json');
      const existingRaw = fs.existsSync(logsFile)
        ? JSON.parse(fs.readFileSync(logsFile, 'utf8'))
        : [];
      existingRaw.push({
        id: 'LOG-LEGACY-001',
        propertyId: auditPropId,
        actorUserId: adminUser.id,
        previousStatus: 'Pending Audit',
        newStatus: 'Verified',
        previousApproval: 'pending',
        newApproval: 'approved',
        notes: 'Pre-migration legacy approval entry',
        createdAt: '2025-01-15T10:00:00.000Z',
      });
      fs.writeFileSync(logsFile, JSON.stringify(existingRaw, null, 2), { mode: 0o600 });

      const withLegacyRes = await apiRequest(`/api/properties/${auditPropId}/verification-logs`, {
        token: adminToken,
      });
      assert.equal(withLegacyRes.status, 200);
      const withLegacy = withLegacyRes.data.logs as VerificationLogItem[];
      const legacyEntry = withLegacy.find((l) => l.id === 'LOG-LEGACY-001');
      assert.ok(legacyEntry, 'Legacy log entry must remain readable');
      assert.equal(legacyEntry.previousPublished, null, 'Must NOT invent previousPublished for legacy logs');
      assert.equal(legacyEntry.newPublished, null, 'Must NOT invent newPublished for legacy logs');
      assert.equal(legacyEntry.actorName, 'Admin Moderator');
      assert.equal(withLegacy[withLegacy.length - 1].id, 'LOG-LEGACY-001', 'Legacy older record sorts last');
    }

    // Verify existing sample & historical datasets remain intact
    const publicCatalogAfter = await apiRequest('/api/properties');
    assert.equal(publicCatalogAfter.status, 200);
    assert.ok((publicCatalogAfter.data.properties as Property[]).some((p) => p.id === 'PROP-BLR-001'));

    // Cleanup test property
    const delRes = await apiRequest(`/api/properties/${auditPropId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  });

  await t.test('7. ManagementPage SSR renders Verification Audit Trail modal states (events, legacy record, empty, loading, error) without edit/delete controls', () => {
    const sampleProp: Property = {
      ...INITIAL_PROPERTIES[0],
      id: 'PROP-AUDIT-MODAL-1',
      name: 'Koramangala Audit Showcase Flat',
    };

    const modalLogs: VerificationLogItem[] = [
      {
        id: 'log-new',
        propertyId: sampleProp.id,
        actorUserId: adminUser.id,
        actorName: 'Admin Moderator',
        actorRole: 'admin',
        actorEmail: adminUser.email,
        eventType: 'Unpublished',
        previousStatus: 'Verified',
        newStatus: 'Verified',
        previousApproval: 'approved',
        newApproval: 'approved',
        previousPublished: true,
        newPublished: false,
        notes: 'Paused during inspection',
        createdAt: '2026-12-06T04:30:00.000Z',
      },
      {
        id: 'log-legacy',
        propertyId: sampleProp.id,
        actorUserId: adminUser.id,
        actorName: 'Admin Moderator',
        actorRole: 'admin',
        eventType: 'Approved',
        previousStatus: 'Pending Audit',
        newStatus: 'Verified',
        previousApproval: 'pending',
        newApproval: 'approved',
        previousPublished: null,
        newPublished: null,
        notes: 'Legacy historical audit log',
        createdAt: '2025-02-10T09:00:00.000Z',
      },
    ];

    const populatedHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        initialUser: adminUser,
        children: React.createElement(ManagementPage, {
          properties: [sampleProp],
          initialManagedProperties: [sampleProp],
          initialAuditModalProp: sampleProp,
          initialAuditLogs: modalLogs,
          onPropertiesChanged: () => {},
          onSelectProperty: () => {},
        }),
      })
    );

    assert.ok(populatedHtml.includes('Verification Audit Trail'));
    assert.ok(populatedHtml.includes('Unpublished'));
    assert.ok(populatedHtml.includes('Published → Unpublished'));
    assert.ok(populatedHtml.includes('approved → approved'));
    assert.ok(populatedHtml.includes('Verified → Verified'));
    assert.ok(populatedHtml.includes('Admin Moderator'));
    assert.ok(populatedHtml.includes('Administrator'));
    assert.ok(populatedHtml.includes(adminUser.id));
    assert.ok(populatedHtml.includes('Paused during inspection'));
    assert.ok(populatedHtml.includes('Legacy record — publication transition unavailable'));
    assert.ok(populatedHtml.includes('Read-only chronological moderation'));

    // Empty state
    const emptyHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        initialUser: adminUser,
        children: React.createElement(ManagementPage, {
          properties: [sampleProp],
          initialManagedProperties: [sampleProp],
          initialAuditModalProp: sampleProp,
          initialAuditLogs: [],
          onPropertiesChanged: () => {},
          onSelectProperty: () => {},
        }),
      })
    );
    assert.ok(emptyHtml.includes('No audit history recorded yet'));

    // Loading state
    const loadingHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        initialUser: adminUser,
        children: React.createElement(ManagementPage, {
          properties: [sampleProp],
          initialManagedProperties: [sampleProp],
          initialAuditModalProp: sampleProp,
          initialIsLoadingLogs: true,
          onPropertiesChanged: () => {},
          onSelectProperty: () => {},
        }),
      })
    );
    assert.ok(loadingHtml.includes('Loading verification audit trail...'));

    // Error state
    const errorHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        initialUser: adminUser,
        children: React.createElement(ManagementPage, {
          properties: [sampleProp],
          initialManagedProperties: [sampleProp],
          initialAuditModalProp: sampleProp,
          initialAuditLogsError: 'Database audit log service unreachable.',
          onPropertiesChanged: () => {},
          onSelectProperty: () => {},
        }),
      })
    );
    assert.ok(errorHtml.includes('Failed to load audit history'));
    assert.ok(errorHtml.includes('Database audit log service unreachable.'));
    assert.ok(errorHtml.includes('Retry'));
  });
});
