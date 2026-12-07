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
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-INVITE-GENUINE';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import { checkSupabaseReady, getSupabaseAdmin } from '../supabaseClient.ts';
import { processBengaluruDataset } from '../bengaluruDataset.ts';
import { getCurrentMarketSummary } from '../currentMarketDataset.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../../data/illustrativeDemoProperties.ts';
import { filterPropertiesForSearch } from '../../utils/amenities.ts';
import {
  DEFAULT_MCDA_WEIGHTS,
  evaluateRecommendations,
} from '../../utils/recommendationEngine.ts';
import {
  getAvailabilityStatusInfo,
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  isApprovedPublicProperty,
} from '../../utils/propertySource.ts';
import {
  GENUINE_CSV_ALL_HEADERS,
  GENUINE_CSV_REQUIRED_HEADERS,
  generateGenuineCsvTemplate,
  parseGenuineConfigurationForCategory,
  setGenuineStoreClientOverride,
} from '../genuinePropertyStore.ts';
import { PropertyCard } from '../../components/common/PropertyCard.tsx';
import { ComparePage } from '../../pages/ComparePage.tsx';
import type { Property, RecommendationPreferences } from '../../types/property.ts';

interface MockSupabaseState {
  genuineProperties: Record<string, any>[];
  genuineLogs: Record<string, any>[];
  failSelectMessage: string | null;
  failBatchInsertMessage: string | null;
  failSingleInsertForName: string | null;
  failLogInsertMessage: string | null;
}

function createIsolatedMockSupabaseClient(state: MockSupabaseState) {
  function applyFilters(rows: Record<string, any>[], eqFilters: Array<[string, any]>) {
    return rows.filter((row) => eqFilters.every(([col, val]) => row[col] === val));
  }

  return {
    from(tableName: string) {
      const getTable = () => {
        if (tableName === 'genuine_properties') return state.genuineProperties;
        if (tableName === 'genuine_verification_logs') return state.genuineLogs;
        throw new Error(`Unexpected mock table access: ${tableName}`);
      };

      return {
        select(_cols?: string) {
          const eqFilters: Array<[string, any]> = [];
          let orderCol: string | null = null;
          let orderAsc = true;
          let limitCount: number | null = null;

          const executeSelect = async () => {
            if (state.failSelectMessage) {
              return { data: null, error: { message: state.failSelectMessage } };
            }
            let rows = applyFilters(getTable(), eqFilters).map((r) => structuredClone(r));
            if (orderCol) {
              const col = orderCol;
              rows.sort((a, b) => {
                const av = String(a[col] ?? '');
                const bv = String(b[col] ?? '');
                return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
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
            order(col: string, opts?: { ascending?: boolean }) {
              orderCol = col;
              orderAsc = opts?.ascending !== false;
              return builder;
            },
            limit(n: number) {
              limitCount = n;
              return builder;
            },
            async single() {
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

        async insert(rawRows: Record<string, any> | Record<string, any>[]) {
          const rows = Array.isArray(rawRows) ? rawRows : [rawRows];
          if (tableName === 'genuine_verification_logs') {
            if (state.failLogInsertMessage) {
              return { data: null, error: { message: state.failLogInsertMessage } };
            }
            const inserted = rows.map((r) => ({
              id: r.id || `mock-log-${state.genuineLogs.length + 1}`,
              created_at: r.created_at || new Date().toISOString(),
              ...structuredClone(r),
            }));
            state.genuineLogs.push(...inserted);
            return { data: inserted, error: null };
          }

          if (rows.length > 1 && state.failBatchInsertMessage) {
            return { data: null, error: { message: state.failBatchInsertMessage } };
          }

          const inserted: Record<string, any>[] = [];
          for (const row of rows) {
            if (state.failSingleInsertForName && row.name === state.failSingleInsertForName) {
              return {
                data: null,
                error: { message: `duplicate key value violates unique constraint (${row.name})` },
              };
            }
            const fpDup = state.genuineProperties.find(
              (r) => r.dedupe_fingerprint === row.dedupe_fingerprint
            );
            if (fpDup) {
              return {
                data: null,
                error: { message: 'duplicate key value violates unique constraint dedupe_fingerprint' },
              };
            }
            inserted.push(structuredClone(row));
          }
          state.genuineProperties.push(...inserted);
          return { data: inserted, error: null };
        },

        update(patch: Record<string, any>) {
          const eqFilters: Array<[string, any]> = [];
          let wantsSelect = false;

          const executeUpdate = async () => {
            const table = getTable();
            let matchedRow: Record<string, any> | null = null;
            for (let i = 0; i < table.length; i += 1) {
              if (eqFilters.every(([col, val]) => table[i][col] === val)) {
                table[i] = { ...table[i], ...structuredClone(patch) };
                matchedRow = structuredClone(table[i]);
              }
            }
            if (!matchedRow) {
              return { data: null, error: { message: 'No matching row found for update' } };
            }
            return { data: wantsSelect ? [matchedRow] : matchedRow, error: null };
          };

          const builder: any = {
            eq(col: string, val: any) {
              eqFilters.push([col, val]);
              return builder;
            },
            select(_cols?: string) {
              wantsSelect = true;
              return builder;
            },
            async single() {
              const res = await executeUpdate();
              if (res.error) return { data: null, error: res.error };
              const row = Array.isArray(res.data) ? res.data[0] : res.data;
              return { data: row, error: null };
            },
            then(onFulfilled: any, onRejected: any) {
              return executeUpdate().then(onFulfilled, onRejected);
            },
          };
          return builder;
        },

        delete() {
          const eqFilters: Array<[string, any]> = [];
          const executeDelete = async () => {
            const table = getTable();
            const remaining = table.filter(
              (row) => !eqFilters.every(([col, val]) => row[col] === val)
            );
            table.splice(0, table.length, ...remaining);
            if (tableName === 'genuine_properties') {
              const remainingLogs = state.genuineLogs.filter(
                (l) => !eqFilters.some(([col, val]) => col === 'id' && l.genuine_property_id === val)
              );
              state.genuineLogs.splice(0, state.genuineLogs.length, ...remainingLogs);
            }
            return { data: null, error: null };
          };
          const builder: any = {
            eq(col: string, val: any) {
              eqFilters.push([col, val]);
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
  };
}

const mockState: MockSupabaseState = {
  genuineProperties: [],
  genuineLogs: [],
  failSelectMessage: null,
  failBatchInsertMessage: null,
  failSingleInsertForName: null,
  failLogInsertMessage: null,
};
const mockSupabaseClient = createIsolatedMockSupabaseClient(mockState);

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
  'genuine_properties.json',
  'genuine_verification_logs.json',
];
const fileSnapshots = new Map<string, string | null>();
const createdSupabaseUserIds: string[] = [];

async function apiRequest(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: any; rawText: string }> {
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

  const rawText = await res.text();
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { raw: rawText };
  }
  return { status: res.status, data, rawText };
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

  // Isolate genuine_properties and genuine_verification_logs 100% from real Supabase
  setGenuineStoreClientOverride({
    mode: 'mock-supabase',
    client: mockSupabaseClient,
    configured: true,
    tableReady: true,
  });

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
  setGenuineStoreClientOverride(null);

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

test('Manual Genuine Property Collection, CSV Validation, Moderation, Supabase Failure Policy & Integration Suite', async (t) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const password = 'GenuineTestPass123!';
  const todayIso = new Date().toISOString().slice(0, 10);
  const twentyDaysAgoIso = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  let userToken = '';
  let ownerToken = '';
  let adminToken = '';
  let importedPgId = '';
  let importedFlatId = '';

  await t.test('1. Setup regular user, owner, and admin test accounts', async () => {
    const userRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Regular Seeker',
        email: `genuine-user-${suffix}@example.com`,
        password,
        role: 'user',
      },
    });
    assert.equal(userRes.status, 201);
    userToken = userRes.data.sessionToken;
    createdSupabaseUserIds.push(userRes.data.user.id);

    const ownerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Property Owner',
        email: `genuine-owner-${suffix}@example.com`,
        password,
        role: 'owner',
      },
    });
    assert.equal(ownerRes.status, 201);
    ownerToken = ownerRes.data.sessionToken;
    createdSupabaseUserIds.push(ownerRes.data.user.id);

    const adminRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Catalog Admin',
        email: `genuine-admin-${suffix}@example.com`,
        password,
        role: 'admin',
        adminInviteCode: process.env.ADMIN_INVITE_CODE,
      },
    });
    assert.equal(adminRes.status, 201);
    adminToken = adminRes.data.sessionToken;
    createdSupabaseUserIds.push(adminRes.data.user.id);
  });

  await t.test('2. Strict RBAC: Only Admin users can access genuine CSV endpoints or edit/verify/logs', async () => {
    const unauthTemplate = await apiRequest('/api/admin/genuine-properties/template');
    assert.equal(unauthTemplate.status, 401);

    const unauthList = await apiRequest('/api/admin/genuine-properties');
    assert.equal(unauthList.status, 401);

    for (const nonAdminToken of [userToken, ownerToken]) {
      const tRes = await apiRequest('/api/admin/genuine-properties/template', {
        token: nonAdminToken,
      });
      assert.equal(tRes.status, 403);

      const listRes = await apiRequest('/api/admin/genuine-properties', {
        token: nonAdminToken,
      });
      assert.equal(listRes.status, 403);

      const previewRes = await apiRequest('/api/admin/genuine-properties/preview-csv', {
        method: 'POST',
        token: nonAdminToken,
        body: { csvText: generateGenuineCsvTemplate() },
      });
      assert.equal(previewRes.status, 403);

      const importRes = await apiRequest('/api/admin/genuine-properties/import-csv', {
        method: 'POST',
        token: nonAdminToken,
        body: { csvText: generateGenuineCsvTemplate() },
      });
      assert.equal(importRes.status, 403);

      const editRes = await apiRequest('/api/admin/genuine-properties/GEN-BLR-FAKE', {
        method: 'PATCH',
        token: nonAdminToken,
        body: { rent: 15000 },
      });
      assert.equal(editRes.status, 403);
    }

    const adminTemplate = await apiRequest('/api/admin/genuine-properties/template', {
      token: adminToken,
    });
    assert.equal(adminTemplate.status, 200);
    for (const col of GENUINE_CSV_REQUIRED_HEADERS) {
      assert.ok(adminTemplate.rawText.includes(col), `Template missing required header: ${col}`);
    }
    for (const col of GENUINE_CSV_ALL_HEADERS) {
      assert.ok(adminTemplate.rawText.includes(col), `Template missing header: ${col}`);
    }
    assert.ok(adminTemplate.rawText.includes('latitude'));
    assert.ok(adminTemplate.rawText.includes('longitude'));
  });

  await t.test('3. PG room-sharing options remain strictly separated from residential BHK values', () => {
    const pgValid = parseGenuineConfigurationForCategory('Student PG', 'Double Sharing');
    assert.equal(pgValid.pgRoomSharing, 'Double Sharing');
    assert.equal(pgValid.residentialBhk, null);

    const pgRejectBhk = parseGenuineConfigurationForCategory('Student PG', '2 BHK');
    assert.ok(pgRejectBhk.error);
    assert.equal(pgRejectBhk.pgRoomSharing, null);

    const flatValid = parseGenuineConfigurationForCategory('Residential', '2 BHK');
    assert.equal(flatValid.residentialBhk, '2 BHK');
    assert.equal(flatValid.pgRoomSharing, null);

    const flatRejectSharing = parseGenuineConfigurationForCategory('Residential', 'Triple Sharing');
    assert.ok(flatRejectSharing.error);
    assert.equal(flatRejectSharing.residentialBhk, null);
  });

  await t.test('4. CSV validation catches missing headers, invalid lat/lng, PG-vs-BHK config, unconsented contact, bad dates/URLs, and duplicates without inventing missing values', async () => {
    const missingHeaderCsv = 'property_name,category,locality\nTest PG,Student PG,Koramangala';
    const missingRes = await apiRequest('/api/admin/genuine-properties/preview-csv', {
      method: 'POST',
      token: adminToken,
      body: { csvText: missingHeaderCsv },
    });
    assert.equal(missingRes.status, 200);
    assert.ok(missingRes.data.preview.missingHeaders.length > 0);

    const missingImportRes = await apiRequest('/api/admin/genuine-properties/import-csv', {
      method: 'POST',
      token: adminToken,
      body: { csvText: missingHeaderCsv },
    });
    assert.equal(missingImportRes.status, 400);

    const dirtyCsv = [
      'property_name,category,locality,address,rent,deposit,bhk_or_room_sharing,furnishing,amenities,contact,contact_consent,source,source_url,availability_confirmation_date,latitude,longitude,nearest_hub,area_sq_ft,description',
      // Row 2: Valid Student PG without contact consent, WITH explicit lat/lng, omitted hub & area
      `Sri Balaji Co-Living PG,Student PG,Koramangala,"18th Main 4th Block Koramangala",12500,20000,Double Sharing,Fully Furnished,"High-Speed WiFi;Power Backup;Meals Included",,no,Manual Site Visit,https://example.com/sri-balaji-pg-${suffix},${twentyDaysAgoIso},12.9365,77.6261,,,Clean double sharing student PG`,
      // Row 3: Valid Residential 2 BHK WITH explicit contact consent, omitted lat/lng (warning emitted)
      `Indira Residency 2BHK Flat,Residential,Indiranagar,"100ft Road HAL 2nd Stage Indiranagar",42000,150000,2 BHK,Semi-Furnished,"High-Speed WiFi;Power Backup;Covered Parking",+91-9876500001,yes,Direct Owner Registry,https://example.com/indira-2bhk-${suffix},${todayIso},,,Indiranagar Metro,1150,Bright 2 BHK residential apartment near metro`,
      // Row 4: Duplicate of Row 2 by URL (only utm_source differs)
      `Sri Balaji Co-Living PG Copy,Student PG,Koramangala,"Another Street Koramangala",12500,20000,Double Sharing,Fully Furnished,"High-Speed WiFi",,no,Manual Site Visit,https://example.com/sri-balaji-pg-${suffix}?utm_source=test,${todayIso},,,,,`,
      // Row 5: Invalid — Student PG using 2 BHK
      `Bad PG Using BHK,Student PG,HSR Layout,"Sector 2 HSR Layout",14000,25000,2 BHK,Fully Furnished,"High-Speed WiFi",,no,Field Check,https://example.com/bad-pg-bhk-${suffix},${todayIso},,,,,`,
      // Row 6: Invalid — Residential using Triple Sharing
      `Bad Flat Using PG Sharing,Residential,Whitefield,"ITPL Main Road",28000,80000,Triple Sharing,Semi-Furnished,"Power Backup",,no,Field Check,https://example.com/bad-flat-sharing-${suffix},${todayIso},,,,,`,
      // Row 7: Invalid — Phone provided without contact_consent=yes
      `Unconsented Contact Flat,Residential,Whitefield,"Brookefield Whitefield",34000,100000,2 BHK,Semi-Furnished,"Power Backup",+91-9988776655,no,Portal Note,https://example.com/unconsented-${suffix},${todayIso},,,,,`,
      // Row 8: Invalid — Future availability date & non-http URL
      `Bad Date & URL Flat,Residential,Jayanagar,"4th Block Jayanagar",36000,120000,2 BHK,Semi-Furnished,"Power Backup",,no,Portal Note,ftp://bad-url.invalid,2099-01-01,,,,,`,
      // Row 9: Invalid — Out of Bengaluru bounds coordinates
      `Out of Bounds Flat,Residential,Jayanagar,"9th Block Jayanagar",32000,100000,2 BHK,Semi-Furnished,"Power Backup",,no,Portal Note,https://example.com/out-bounds-${suffix},${todayIso},19.0760,72.8777,,,`,
      // Row 10: Invalid — Partial coordinate (latitude only)
      `Partial Coord PG,Student PG,BTM Layout,"2nd Stage BTM Layout",10500,15000,Triple Sharing,Fully Furnished,"High-Speed WiFi",,no,Portal Note,https://example.com/partial-coord-${suffix},${todayIso},12.9166,,,,`,
    ].join('\n');

    const previewRes = await apiRequest('/api/admin/genuine-properties/preview-csv', {
      method: 'POST',
      token: adminToken,
      body: { csvText: dirtyCsv },
    });
    assert.equal(previewRes.status, 200);
    const preview = previewRes.data.preview;

    assert.equal(preview.totalRows, 9);
    assert.equal(preview.validCount, 2);
    assert.equal(preview.duplicateCount, 1);
    assert.equal(preview.invalidCount, 6);

    assert.equal(preview.rows[0].status, 'valid');
    assert.equal(preview.rows[0].rawPreview.latitude, '12.9365');
    assert.equal(preview.rows[0].rawPreview.longitude, '77.6261');
    assert.equal(preview.rows[1].status, 'valid');
    assert.ok(preview.rows[1].warnings?.some((w: string) => w.includes('latitude/longitude')));
    assert.equal(preview.rows[2].status, 'duplicate');
    assert.equal(preview.rows[2].duplicateInfo.scope, 'csv_batch');
    assert.equal(preview.rows[3].status, 'invalid');
    assert.ok(preview.rows[3].errors.some((e: string) => e.includes('room-sharing')));
    assert.equal(preview.rows[4].status, 'invalid');
    assert.ok(preview.rows[4].errors.some((e: string) => e.includes('BHK')));
    assert.equal(preview.rows[5].status, 'invalid');
    assert.ok(preview.rows[5].errors.some((e: string) => e.includes('contact_consent')));
    assert.equal(preview.rows[6].status, 'invalid');
    assert.equal(preview.rows[7].status, 'invalid');
    assert.ok(preview.rows[7].errors.some((e: string) => e.includes('Bengaluru urban bounds')));
    assert.equal(preview.rows[8].status, 'invalid');
    assert.ok(preview.rows[8].errors.some((e: string) => e.includes('Both latitude and longitude')));

    // Import valid rows cleanly into mock Supabase
    const importRes = await apiRequest('/api/admin/genuine-properties/import-csv', {
      method: 'POST',
      token: adminToken,
      body: { csvText: dirtyCsv },
    });
    assert.equal(importRes.status, 201);
    const result = importRes.data.result;
    assert.equal(result.storageMode, 'supabase-postgres');
    assert.equal(result.insertedCount, 2);
    assert.equal(result.importedCount, 2);
    assert.equal(result.duplicateCount, 1);
    assert.equal(result.invalidCount, 6);
    assert.equal(result.skippedCount, 7);
    assert.equal(result.failedCount, 0);
    assert.equal(result.auditLogRecorded, true);

    const pgProp = result.importedProperties.find(
      (p: Property) => p.category === 'Student PG'
    ) as Property;
    const flatProp = result.importedProperties.find(
      (p: Property) => p.category === 'Residential'
    ) as Property;
    assert.ok(pgProp && flatProp);
    importedPgId = pgProp.id;
    importedFlatId = flatProp.id;

    // Newly imported listings MUST NEVER be Verified or currently available or published
    for (const p of [pgProp, flatProp]) {
      assert.equal(p.verificationStatus, 'Pending Audit');
      assert.equal(p.approvalStatus, 'pending');
      assert.equal(p.isPublished, false);
      assert.equal(p.sourceDetails?.isGenuineManualImport, true);
      assert.equal(p.sourceDetails?.isCurrentlyAvailable, false);
      assert.equal(isApprovedPublicProperty(p), false);
      // Unverified metrics MUST NOT be invented
      assert.equal(p.distance, -1);
      assert.equal(p.transport.transportDataStatus, 'unknown');
      assert.equal(p.transport.distanceToMetroKm, -1);
      assert.equal(p.communityScore, 0);
      assert.equal(p.communityBreakdown.status, 'unknown');
    }

    // Explicit PG coordinates preserved, omitted nearestHub/areaSqFt stay uninvented
    assert.deepEqual(pgProp.coordinates, [12.9365, 77.6261]);
    assert.equal(pgProp.nearestHub, '');
    assert.equal(pgProp.specs.areaSqFt, 0);

    // Consent preservation check
    assert.equal(pgProp.sourceDetails?.contactConsent, false);
    assert.equal(pgProp.sourceDetails?.contactInfo, undefined);
    assert.equal(flatProp.sourceDetails?.contactConsent, true);
    assert.equal(flatProp.sourceDetails?.contactInfo, '+91-9876500001');

    // Separated PG vs BHK specs check
    assert.equal(pgProp.specs.pgRoomSharing, 'Double Sharing');
    assert.equal(pgProp.specs.residentialBhk, null);
    assert.equal(flatProp.specs.residentialBhk, '2 BHK');
    assert.equal(flatProp.specs.pgRoomSharing, null);

    // Verify audit logs created on import in mock genuine_verification_logs
    assert.equal(mockState.genuineLogs.filter((l) => l.action_type === 'csv_import').length, 2);

    // Re-importing the exact same CSV detects existing database duplicates!
    const secondPreview = await apiRequest('/api/admin/genuine-properties/preview-csv', {
      method: 'POST',
      token: adminToken,
      body: { csvText: dirtyCsv },
    });
    assert.equal(secondPreview.status, 200);
    assert.equal(secondPreview.data.preview.validCount, 0);
    assert.ok(
      secondPreview.data.preview.rows
        .slice(0, 2)
        .every(
          (r: any) =>
            r.status === 'duplicate' &&
            r.duplicateInfo?.scope === 'existing_database'
        )
    );
  });

  await t.test('5. Partial batch persistence failure recovers valid rows cleanly and reports failedRows (HTTP 207)', async () => {
    const partialCsv = [
      GENUINE_CSV_ALL_HEADERS.join(','),
      `Batch Recoverable PG A,Student PG,HSR Layout,"Sector 1 HSR Layout",11000,18000,Double Sharing,Fully Furnished,"High-Speed WiFi;Power Backup",,no,Site Survey,https://example.com/recover-pg-a-${suffix},${todayIso},12.9125,77.6442,,,Valid row A`,
      `Batch Failing PG B,Student PG,BTM Layout,"1st Stage BTM Layout",9500,15000,Triple Sharing,Semi-Furnished,"High-Speed WiFi",,no,Site Survey,https://example.com/recover-pg-b-${suffix},${todayIso},12.9168,77.6102,,,Simulated failing row B`,
    ].join('\n');

    mockState.failBatchInsertMessage = 'Simulated batch constraint error';
    mockState.failSingleInsertForName = 'Batch Failing PG B';
    try {
      const partialRes = await apiRequest('/api/admin/genuine-properties/import-csv', {
        method: 'POST',
        token: adminToken,
        body: { csvText: partialCsv },
      });
      assert.equal(partialRes.status, 207);
      const r = partialRes.data.result;
      assert.equal(r.insertedCount, 1);
      assert.equal(r.failedCount, 1);
      assert.equal(r.failedRows.length, 1);
      assert.equal(r.failedRows[0].propertyName, 'Batch Failing PG B');
      assert.ok(r.failedRows[0].rowNumber === 3);
      assert.ok(r.warnings.length >= 1);

      const cleanId = r.importedProperties[0].id;
      const delRes = await apiRequest(`/api/admin/genuine-properties/${encodeURIComponent(cleanId)}`, {
        method: 'DELETE',
        token: adminToken,
      });
      assert.equal(delRes.status, 200);
    } finally {
      mockState.failBatchInsertMessage = null;
      mockState.failSingleInsertForName = null;
    }
  });

  await t.test('6. Admin Edit, Request Changes, Rejection, Approval & Availability Workflow with Audit Trail', async () => {
    // Public catalog hides pending genuine listings
    const publicBefore = await apiRequest('/api/properties');
    assert.equal(publicBefore.status, 200);
    const idsBefore = new Set((publicBefore.data.properties as Property[]).map((p) => p.id));
    assert.equal(idsBefore.has(importedPgId), false);
    assert.equal(idsBefore.has(importedFlatId), false);

    // Public single lookup of unapproved genuine listing returns 404
    const publicHiddenSingle = await apiRequest(`/api/properties/${encodeURIComponent(importedPgId)}`);
    assert.equal(publicHiddenSingle.status, 404);

    // Admin single lookup succeeds
    const adminSingle = await apiRequest(`/api/properties/${encodeURIComponent(importedPgId)}`, {
      token: adminToken,
    });
    assert.equal(adminSingle.status, 200);

    // 1. Admin edits PG details (e.g. rent & coordinates & notes) -> triggers 'edit' audit log & stays Pending Audit
    const editRes = await apiRequest(`/api/admin/genuine-properties/${encodeURIComponent(importedPgId)}`, {
      method: 'PATCH',
      token: adminToken,
      body: {
        rent: 13200,
        latitude: 12.9371,
        longitude: 77.6272,
        notes: 'Corrected rent from warden sheet and refined Koramangala coordinates.',
      },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.property.rent, 13200);
    assert.deepEqual(editRes.data.property.coordinates, [12.9371, 77.6272]);
    assert.equal(editRes.data.property.verificationStatus, 'Pending Audit');
    assert.equal(editRes.data.property.isPublished, false);

    // Rejecting category mismatch during Admin Edit fails cleanly (400)
    const badEditRes = await apiRequest(`/api/admin/genuine-properties/${encodeURIComponent(importedPgId)}`, {
      method: 'PATCH',
      token: adminToken,
      body: { category: 'Student PG', bhkOrRoomSharing: '2 BHK' },
    });
    assert.equal(badEditRes.status, 400);

    // 2. Request changes -> keeps listing unpublished
    const changesRes = await apiRequest(
      `/api/admin/genuine-properties/${encodeURIComponent(importedPgId)}/verify`,
      {
        method: 'PATCH',
        token: adminToken,
        body: { decision: 'changes_requested', notes: 'Check floor number with warden.' },
      }
    );
    assert.equal(changesRes.status, 200);
    assert.equal(changesRes.data.property.approvalStatus, 'changes_requested');
    assert.equal(changesRes.data.property.isPublished, false);

    // 3. Reject flat temporarily -> prevents publication
    const rejectRes = await apiRequest(
      `/api/admin/genuine-properties/${encodeURIComponent(importedFlatId)}/verify`,
      {
        method: 'PATCH',
        token: adminToken,
        body: { decision: 'reject', notes: 'Double-checking owner registry proof.' },
      }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.property.verificationStatus, 'Rejected');
    assert.equal(rejectRes.data.property.isPublished, false);

    const publicDuringReject = await apiRequest('/api/properties');
    assert.equal(
      (publicDuringReject.data.properties as Property[]).some((p) => p.id === importedFlatId),
      false
    );

    // 4. Approve details & source for both listings -> published, yet availability remains independent!
    for (const id of [importedPgId, importedFlatId]) {
      const verifyRes = await apiRequest(
        `/api/admin/genuine-properties/${encodeURIComponent(id)}/verify`,
        {
          method: 'PATCH',
          token: adminToken,
          body: {
            decision: 'approve',
            notes: 'Verified listing details and source URL manually; availability remains independent.',
          },
        }
      );
      assert.equal(verifyRes.status, 200);
      const updated = verifyRes.data.property as Property;
      assert.equal(updated.verificationStatus, 'Verified');
      assert.equal(updated.approvalStatus, 'approved');
      assert.equal(updated.isPublished, true);
      assert.equal(updated.sourceDetails?.isCurrentlyAvailable, false);
    }

    // 5. Confirm live availability explicitly on the flat for today
    const availRes = await apiRequest(
      `/api/admin/genuine-properties/${encodeURIComponent(importedFlatId)}/availability`,
      {
        method: 'PATCH',
        token: adminToken,
        body: {
          isCurrentlyAvailable: true,
          availabilityConfirmationDate: todayIso,
          notes: 'Telephonically confirmed vacant flat with owner.',
        },
      }
    );
    assert.equal(availRes.status, 200);
    const confirmedFlat = availRes.data.property as Property;
    const confirmedAvail = getAvailabilityStatusInfo(confirmedFlat);
    assert.equal(confirmedAvail.isCurrentlyAvailable, true);
    assert.equal(confirmedAvail.isStale, false);
    assert.equal(confirmedAvail.statusTone, 'confirmed');
    assert.equal(confirmedAvail.confirmationDate, todayIso);

    // 6. Inspect audit logs across all 4 action types
    const pgLogsRes = await apiRequest(
      `/api/admin/genuine-properties/${encodeURIComponent(importedPgId)}/logs`,
      { token: adminToken }
    );
    assert.equal(pgLogsRes.status, 200);
    const pgActionTypes = new Set(pgLogsRes.data.logs.map((l: any) => l.actionType));
    assert.ok(pgActionTypes.has('csv_import'));
    assert.ok(pgActionTypes.has('edit'));
    assert.ok(pgActionTypes.has('details_verification'));

    const flatLogsRes = await apiRequest(
      `/api/admin/genuine-properties/${encodeURIComponent(importedFlatId)}/logs`,
      { token: adminToken }
    );
    assert.equal(flatLogsRes.status, 200);
    const flatActionTypes = new Set(flatLogsRes.data.logs.map((l: any) => l.actionType));
    assert.ok(flatActionTypes.has('availability_update'));
  });

  await t.test('7. Simulated Supabase failure NEVER falls back silently to local JSON', async () => {
    setGenuineStoreClientOverride({
      mode: 'mock-supabase',
      client: mockSupabaseClient,
      configured: true,
      tableReady: false,
      tableProbeReason: 'Simulated Supabase connection failure',
    });
    mockState.failSelectMessage = 'Simulated Supabase connection failure';

    try {
      const statusRes = await apiRequest('/api/db/status');
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.data.genuineProperties.storageMode, 'supabase-unavailable');
      assert.equal(statusRes.data.genuineProperties.tableReady, false);
      assert.ok(
        String(statusRes.data.genuineProperties.reason).includes('Simulated Supabase connection failure')
      );

      const adminListRes = await apiRequest('/api/admin/genuine-properties', {
        token: adminToken,
      });
      assert.equal(adminListRes.status, 503);
      assert.ok(String(adminListRes.data.error).includes('Simulated Supabase connection failure'));

      const importFailRes = await apiRequest('/api/admin/genuine-properties/import-csv', {
        method: 'POST',
        token: adminToken,
        body: { csvText: generateGenuineCsvTemplate() },
      });
      assert.equal(importFailRes.status, 503);
      assert.ok(String(importFailRes.data.error).includes('Simulated Supabase connection failure'));

      const publicIsolatedRes = await apiRequest('/api/properties');
      assert.equal(publicIsolatedRes.status, 200);
      assert.ok(Array.isArray(publicIsolatedRes.data.properties));
      assert.ok(publicIsolatedRes.data.properties.length >= 11);
      assert.ok(
        !publicIsolatedRes.data.properties.some((p: any) =>
          String(p.id || '').startsWith('GEN-BLR-')
        ),
        'Public catalog must isolate genuine failure with empty genuine list (never silent local genuine fallback)'
      );
    } finally {
      mockState.failSelectMessage = null;
      setGenuineStoreClientOverride({
        mode: 'mock-supabase',
        client: mockSupabaseClient,
        configured: true,
        tableReady: true,
      });
    }
  });

  await t.test('8. Approved genuine listings integrate cleanly across Search, MCDA, ML predictions & UI (no invented distances/areas)', async () => {
    const publicRes = await apiRequest('/api/properties');
    assert.equal(publicRes.status, 200);
    const allPublic = publicRes.data.properties as Property[];
    const pgProp = allPublic.find((p) => p.id === importedPgId)!;
    const flatProp = allPublic.find((p) => p.id === importedFlatId)!;
    assert.ok(pgProp && flatProp);

    // Search with Residential + 2 BHK matches the flat and NEVER matches the PG
    const twoBhkResults = filterPropertiesForSearch(allPublic, {
      selectedCategory: 'Residential',
      preferredBhk: '2 BHK',
      selectedAmenities: ['High-Speed WiFi', 'Power Backup'],
    });
    assert.ok(twoBhkResults.matchedProperties.some((p) => p.id === importedFlatId));
    assert.ok(!twoBhkResults.matchedProperties.some((p) => p.id === importedPgId));

    // Search with Student PG finds the genuine PG cleanly
    const pgResults = filterPropertiesForSearch(allPublic, {
      selectedCategory: 'Student PG',
      selectedLocality: 'Koramangala',
      maxBudget: 15000,
    });
    assert.ok(pgResults.matchedProperties.some((p) => p.id === importedPgId));

    // MCDA recommendations evaluate both genuine properties with unknown community/transport excluded honestly
    const pgPrefs: RecommendationPreferences = {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'Koramangala',
      minBudget: 5000,
      maxBudget: 18000,
      maxDistanceKm: 5,
      requiredAmenities: ['High-Speed WiFi'],
      requiresMetro: false,
      minCommunityScore: 0,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };
    const recRes = evaluateRecommendations(allPublic, pgPrefs);
    const matchedPgRec = recRes.exactMatches.find((r) => r.property.id === importedPgId);
    assert.ok(matchedPgRec, 'Genuine verified PG must appear in MCDA recommendations');
    assert.equal(matchedPgRec!.breakdown.community.isUnknown, true);
    assert.equal(matchedPgRec!.breakdown.transport.isUnknown, true);
    assert.ok(matchedPgRec!.suitabilityScore > 0);
    assert.ok(
      matchedPgRec!.rankingReasons.some((reason) =>
        reason.includes('Live Availability Unconfirmed')
      )
    );

    // ML predictions include approved genuine properties & handle omitted areaSqFt cleanly
    const mlRes = await apiRequest('/api/ml/property-predictions');
    assert.equal(mlRes.status, 200);
    assert.ok(mlRes.data.predictionsByPropertyId[importedFlatId]);
    assert.ok(mlRes.data.predictionsByPropertyId[importedPgId]);
    assert.equal(
      mlRes.data.predictionsByPropertyId[importedFlatId].currentMarketBenchmark?.locality,
      'Indiranagar'
    );
    assert.equal(
      mlRes.data.predictionsByPropertyId[importedFlatId].currentMarketBenchmark?.bhkLabel,
      '2BHK'
    );

    // UI SSR checks: NO invented metro km, NO invented hub km, NO 0 sq.ft
    const pgCardHtml = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: pgProp,
        onSelect: () => {},
      })
    );
    assert.equal(getGenuineConfigurationLabel(pgProp), 'Double Sharing');
    assert.ok(pgCardHtml.includes('Double Sharing'));
    assert.ok(pgCardHtml.includes('Manual Site Visit'));
    assert.ok(pgCardHtml.includes('Metro distance not verified'));
    assert.ok(pgCardHtml.includes('Hub distance not verified'));
    assert.ok(!pgCardHtml.includes('-1 km'));
    assert.ok(pgCardHtml.includes(twentyDaysAgoIso));
    assert.ok(pgCardHtml.includes('Unknown'));
    assert.equal(getPropertySourceInfo(pgProp).consentedContact, undefined);

    const compareHtml = renderToStaticMarkup(
      React.createElement(ComparePage, {
        properties: [pgProp, flatProp],
        compareIds: [pgProp.id, flatProp.id],
        onRemoveFromCompare: () => {},
        onClearCompare: () => {},
        onAddToCompare: () => {},
        preferences: pgPrefs,
        onSelectProperty: () => {},
      })
    );
    assert.ok(compareHtml.includes('Metro distance not verified'));
    assert.ok(compareHtml.includes('Hub distance not verified'));
    assert.ok(compareHtml.includes('Area not specified'));
    assert.ok(compareHtml.includes('1150 sq.ft'));
    assert.ok(!/(?:^|[^0-9])-1 km/.test(compareHtml));
    assert.ok(!/(?:^|[^0-9])0 sq\.ft/.test(compareHtml));

    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    const prevNavigator = (globalThis as any).navigator;
    if (!prevWindow) {
      const dummyStyle: Record<string, string> = {};
      const dummyEl = () => ({
        style: dummyStyle,
        setAttribute: () => {},
        appendChild: () => {},
        classList: { add: () => {}, remove: () => {} },
      });
      (globalThis as any).window = {
        devicePixelRatio: 1,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      (globalThis as any).document = {
        documentElement: { style: dummyStyle },
        createElement: dummyEl,
        getElementsByTagName: () => [],
      };
      if (!prevNavigator) {
        (globalThis as any).navigator = { userAgent: 'node-test', platform: 'linux' };
      }
    }
    try {
      const { MapPage } = await import('../../pages/MapPage.tsx');
      const mapHtml = renderToStaticMarkup(
        React.createElement(MapPage, {
          properties: [pgProp, flatProp],
          onSelectProperty: () => {},
          selectedProperty: pgProp,
        })
      );
      assert.ok(mapHtml.includes('Metro distance not verified'));
      assert.ok(mapHtml.includes('Hub distance not verified'));
      assert.ok(!/(?:^|[^0-9])-1 km/.test(mapHtml));
    } finally {
      if (!prevWindow) delete (globalThis as any).window;
      if (!prevDocument) delete (globalThis as any).document;
      if (!prevNavigator) delete (globalThis as any).navigator;
    }
  });

  await t.test('9. Existing datasets (879 historical, 491 RentWise, 13 sample, 10 demo) remain untouched', async () => {
    const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
    assert.equal(cleanedRows.length, 879);
    assert.equal(INITIAL_PROPERTIES.length, 13);
    assert.equal(ILLUSTRATIVE_DEMO_PROPERTIES.length, 10);

    const marketSummary = await getCurrentMarketSummary();
    assert.equal(marketSummary.validationStats.validSnapshotRows, 491);
    assert.equal(marketSummary.latestBenchmarks.length, 31);
  });
});
