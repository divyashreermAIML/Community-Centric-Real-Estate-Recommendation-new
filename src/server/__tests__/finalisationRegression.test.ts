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
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-FINALISATION';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import {
  resolvePropertyImageUrl,
  sanitizeSafeImageUrl,
} from '../../utils/imageUtils.ts';
import {
  saveProviderAccountType,
  incrementPropertyViewCount,
} from '../preferencesStore.ts';

let server: http.Server;
let closeSessionStore: (() => Promise<void>) | undefined;
let baseUrl = '';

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
      const fullPath = path.join(dataDir, name);
      fileSnapshots.set(
        fullPath,
        fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null
      );
    }
  }

  const { createApp } = await import('../../../server.ts');
  const app = await createApp({ skipFrontendMiddleware: true });
  closeSessionStore = app.locals.closeSessionStore as (() => Promise<void>) | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test HTTP port.');
  }
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (closeSessionStore) {
    await closeSessionStore();
  }
  for (const [fullPath, original] of fileSnapshots.entries()) {
    if (original === null) {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } else {
      fs.writeFileSync(fullPath, original, 'utf8');
    }
  }
});

test('1. Image and panorama URL sanitization blocks dangerous schemes and traversal', () => {
  assert.equal(sanitizeSafeImageUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeSafeImageUrl('data:text/html,<script>alert(1)</script>'), undefined);
  assert.equal(sanitizeSafeImageUrl('//evil.example.com/payload.jpg'), undefined);
  assert.equal(sanitizeSafeImageUrl('/images/../etc/passwd'), undefined);
  assert.equal(sanitizeSafeImageUrl('/api/admin/users'), undefined);

  assert.equal(
    sanitizeSafeImageUrl('/src/assets/images/residential.jpg'),
    '/images/residential.jpg'
  );
  assert.equal(
    sanitizeSafeImageUrl('https://images.example.com/blr/flat.jpg'),
    'https://images.example.com/blr/flat.jpg'
  );
  assert.equal(
    resolvePropertyImageUrl('javascript:alert(1)', 'Student PG'),
    '/images/bengaluru_student_pg_1794064061182.jpg'
  );
});

test('2. Provider account type normalization supports all 5 canonical roles plus legacy aliases', async () => {
  assert.equal(await saveProviderAccountType('TEST-PROV-1', 'Individual Owner'), 'Individual Owner');
  assert.equal(await saveProviderAccountType('TEST-PROV-1', 'Landlord'), 'Landlord');
  assert.equal(
    await saveProviderAccountType('TEST-PROV-1', 'Real-Estate Agent / Broker'),
    'Real-Estate Agent / Broker'
  );
  assert.equal(
    await saveProviderAccountType('TEST-PROV-1', 'Real Estate Agent'),
    'Real-Estate Agent / Broker'
  );
  assert.equal(
    await saveProviderAccountType('TEST-PROV-1', 'PG & Co-Living Operator'),
    'PG & Co-Living Operator'
  );
  assert.equal(
    await saveProviderAccountType('TEST-PROV-1', 'Co-Living Operator'),
    'PG & Co-Living Operator'
  );
  assert.equal(await saveProviderAccountType('TEST-PROV-1', 'Unknown Spoof Role'), undefined);
});

test('3. Property view counter validates ID format and rejects nonexistent or historical IDs', async () => {
  assert.equal(await incrementPropertyViewCount('HIST-BLR-100'), 0);
  assert.equal(await incrementPropertyViewCount('../bad/id'), 0);

  const badFormatRes = await apiRequest('/api/properties/bad$id!/view', { method: 'POST' });
  assert.equal(badFormatRes.status, 400);

  const histRes = await apiRequest('/api/properties/HIST-BLR-001/view', { method: 'POST' });
  assert.equal(histRes.status, 400);

  const missingRes = await apiRequest('/api/properties/PROP-DOES-NOT-EXIST/view', { method: 'POST' });
  assert.equal(missingRes.status, 404);

  const validRes = await apiRequest('/api/properties/PROP-BLR-001/view', { method: 'POST' });
  assert.equal(validRes.status, 200);
  assert.equal(validRes.data.propertyId, 'PROP-BLR-001');
  assert.ok(Number(validRes.data.views) >= 1);
});

test('4. Property creation sanitizes unsafe imageUrl, galleryImages, and virtualTour scene URLs', async () => {
  const email = `owner.san.${Date.now()}@example.com`;
  const regRes = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Sanitization Owner',
      email,
      password: 'StrongPassword#2026',
      role: 'owner',
      persona: 'Working Professional',
      providerAccountType: 'Real-Estate Agent / Broker',
    },
  });
  assert.equal(regRes.status, 201);
  const ownerToken = regRes.data.sessionToken as string;
  assert.equal(regRes.data.user.providerAccountType, 'Real-Estate Agent / Broker');

  const createRes = await apiRequest('/api/properties', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Indiranagar Clean Studio Test',
      category: 'Residential',
      location: '100 Feet Road, Indiranagar, Bengaluru',
      locality: 'Indiranagar',
      rent: 24000,
      deposit: 72000,
      nearestHub: 'Indiranagar Metro',
      imageUrl: 'javascript:alert(1)',
      specs: {
        areaSqFt: 650,
        occupancyOrType: '1 BHK Flat',
        furnishing: 'Semi-Furnished',
        galleryImages: ['javascript:alert(2)', '/images/tours/tour_apartment_living.jpg'],
        virtualTour: {
          hasPanorama: true,
          isSampleMedia: false,
          label: 'Owner Media',
          scenes: [
            { id: 'bad', title: 'Bad Scene', imageUrl: 'data:text/html,xss', isPanorama: true },
            {
              id: 'good',
              title: 'Living Room',
              imageUrl: '/images/tours/tour_apartment_living.jpg',
              isPanorama: true,
            },
          ],
        },
      },
    },
  });
  assert.equal(createRes.status, 201);
  const created = createRes.data.property;
  assert.equal(created.imageUrl, '/images/bengaluru_residential_apt_1794064061625.jpg');
  assert.deepEqual(created.specs.galleryImages, ['/images/tours/tour_apartment_living.jpg']);
  assert.equal(created.specs.virtualTour.scenes.length, 1);
  assert.equal(created.specs.virtualTour.scenes[0].id, 'good');
});

test('5. Admin DB migration SQL endpoint exposes ordered migrations 001-005 only to admins', async () => {
  const unauthRes = await apiRequest('/api/admin/db/migration-sql');
  assert.equal(unauthRes.status, 401);

  const adminEmail = `admin.final.${Date.now()}@example.com`;
  const adminReg = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Finalisation Admin',
      email: adminEmail,
      password: 'AdminPassword#2026',
      role: 'admin',
      adminInviteCode: process.env.ADMIN_INVITE_CODE,
    },
  });
  assert.equal(adminReg.status, 201);
  const adminToken = adminReg.data.sessionToken as string;

  const sqlRes = await apiRequest('/api/admin/db/migration-sql', { token: adminToken });
  assert.equal(sqlRes.status, 200);
  assert.equal(sqlRes.data.filename, '001_phase2_schema.sql');
  assert.ok(Array.isArray(sqlRes.data.migrations));
  const filenames = sqlRes.data.migrations.map((m: { filename: string }) => m.filename);
  assert.deepEqual(filenames, [
    '001_phase2_schema.sql',
    '002_current_rental_market.sql',
    '003_genuine_properties.sql',
    '004_verification_log_publication_fields.sql',
    '005_user_preferences_and_metrics.sql',
  ]);
});
