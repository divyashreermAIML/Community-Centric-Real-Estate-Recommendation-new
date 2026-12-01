/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserProfile } from '../types/auth.ts';
import type {
  ApprovalStatus,
  Property,
  VerificationStatus,
} from '../types/property.ts';
import {
  normalizeAmenitiesList,
  normalizeLocalityName,
  normalizePropertyCategory,
} from '../utils/amenities.ts';
import {
  computeDaysSinceIsoDate,
  normalizePropertySourceDetails,
  sanitizeProvenanceUrl,
} from '../utils/propertySource.ts';
import { parseCsvRfc4180 } from './bengaluruDataset.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import { getSupabaseAdmin, getSupabaseEnvStatus } from './supabaseClient.ts';

export class GenuinePersistenceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'GenuinePersistenceError';
    this.statusCode = statusCode;
  }
}

export interface GenuineStoreTestOverride {
  mode: 'default' | 'local-isolated' | 'mock-supabase';
  client?: any;
  configured?: boolean;
  tableReady?: boolean;
  tableProbeReason?: string;
}

let testOverride: GenuineStoreTestOverride = { mode: 'default' };

export function setGenuineStoreClientOverride(override?: GenuineStoreTestOverride | null): void {
  testOverride = override || { mode: 'default' };
}

export function isSupabaseConfiguredForGenuineStore(): boolean {
  if (testOverride.mode === 'local-isolated') return false;
  if (testOverride.mode === 'mock-supabase') return testOverride.configured ?? true;
  return getSupabaseEnvStatus().configured;
}

function getGenuineSupabaseClient(): any {
  if (testOverride.mode === 'local-isolated') return null;
  if (testOverride.mode === 'mock-supabase') return testOverride.client ?? null;
  return getSupabaseAdmin();
}

export const GENUINE_CSV_REQUIRED_HEADERS = [
  'property_name',
  'category',
  'locality',
  'address',
  'rent',
  'deposit',
  'bhk_or_room_sharing',
  'furnishing',
  'amenities',
  'contact',
  'contact_consent',
  'source',
  'source_url',
  'availability_confirmation_date',
] as const;

export const GENUINE_CSV_OPTIONAL_HEADERS = [
  'latitude',
  'longitude',
  'nearest_hub',
  'area_sq_ft',
  'description',
] as const;

export const GENUINE_CSV_ALL_HEADERS = [
  ...GENUINE_CSV_REQUIRED_HEADERS,
  ...GENUINE_CSV_OPTIONAL_HEADERS,
] as const;

export const GENUINE_PROPERTY_ID_PREFIX = 'GEN-BLR-';

const CATEGORY_FALLBACK_IMAGES: Record<'Student PG' | 'Residential', string> = {
  'Student PG': '/images/bengaluru_student_pg_1794064061182.jpg',
  Residential: '/images/bengaluru_residential_apt_1794064061625.jpg',
};

interface LocalityGeoProfile {
  lat: number;
  lng: number;
  nearestHub: string;
  metroStation: string;
  distanceToMetroKm: number;
  metroConnectivity: boolean;
  busStopProximity: string;
}

const BENGALURU_LOCALITY_PROFILES: Record<string, LocalityGeoProfile> = {
  Koramangala: {
    lat: 12.9352,
    lng: 77.6245,
    nearestHub: 'Christ University / Sony World Junction',
    metroStation: 'South End Circle Metro',
    distanceToMetroKm: 3.1,
    metroConnectivity: false,
    busStopProximity: '200m to Koramangala BMTC Stop',
  },
  Indiranagar: {
    lat: 12.9784,
    lng: 77.6408,
    nearestHub: '100ft Road & Bagmane Tech Park',
    metroStation: 'Indiranagar Metro (Purple Line)',
    distanceToMetroKm: 0.7,
    metroConnectivity: true,
    busStopProximity: '150m to CMH Road BMTC Stop',
  },
  'HSR Layout': {
    lat: 12.9121,
    lng: 77.6446,
    nearestHub: '27th Main & EcoSpace Outer Ring Road',
    metroStation: 'HSR Layout Sector 2 Feeder',
    distanceToMetroKm: 2.4,
    metroConnectivity: true,
    busStopProximity: '150m to BDA Complex Bus Stop',
  },
  Whitefield: {
    lat: 12.9698,
    lng: 77.75,
    nearestHub: 'ITPL & Brigade Metropolis',
    metroStation: 'Pattandur Agrahara Metro (Purple Line)',
    distanceToMetroKm: 1.1,
    metroConnectivity: true,
    busStopProximity: '200m to ITPL Main Road BMTC Stop',
  },
  'Electronic City': {
    lat: 12.8452,
    lng: 77.6602,
    nearestHub: 'Infosys Gate / Electronic City Phase 1',
    metroStation: 'Electronic City Yellow Line Corridor',
    distanceToMetroKm: 1.3,
    metroConnectivity: true,
    busStopProximity: '200m to Wipro Gate Bus Stop',
  },
  Malleshwaram: {
    lat: 13.0031,
    lng: 77.5643,
    nearestHub: 'IISc Campus & 8th Cross',
    metroStation: 'Mantri Square Sampige Road Metro',
    distanceToMetroKm: 0.9,
    metroConnectivity: true,
    busStopProximity: '120m to Margosa Road BMTC Stop',
  },
  Jayanagar: {
    lat: 12.9299,
    lng: 77.5838,
    nearestHub: 'Jayanagar 4th Block & RV Road',
    metroStation: 'Jayanagar Metro (Green Line)',
    distanceToMetroKm: 0.8,
    metroConnectivity: true,
    busStopProximity: '150m to Jayanagar 4th Block Bus Station',
  },
  Bellandur: {
    lat: 12.9255,
    lng: 77.6762,
    nearestHub: 'Ecospace / Embassy TechVillage',
    metroStation: 'Bellandur Gate ORR Corridor',
    distanceToMetroKm: 2.5,
    metroConnectivity: false,
    busStopProximity: '250m to Bellandur Gate ORR Stop',
  },
  Rajajinagar: {
    lat: 12.9982,
    lng: 77.553,
    nearestHub: 'Orion Mall & World Trade Center',
    metroStation: 'Rajajinagar Metro (Green Line)',
    distanceToMetroKm: 0.8,
    metroConnectivity: true,
    busStopProximity: '150m to Dr. Rajkumar Road BMTC Stop',
  },
  Hebbal: {
    lat: 13.0358,
    lng: 77.597,
    nearestHub: 'Manyata Tech Park & Kirloskar Business Park',
    metroStation: 'Hebbal Flyover Transit Corridor',
    distanceToMetroKm: 2.8,
    metroConnectivity: false,
    busStopProximity: '200m to Hebbal Ring Road Stop',
  },
  'BTM Layout': {
    lat: 12.9166,
    lng: 77.6101,
    nearestHub: 'Silk Board & Udupi Garden Junction',
    metroStation: 'BTM Layout Outer Ring Corridor',
    distanceToMetroKm: 1.8,
    metroConnectivity: true,
    busStopProximity: '150m to Udupi Garden BMTC Stop',
  },
  Marathahalli: {
    lat: 12.9569,
    lng: 77.7011,
    nearestHub: 'Cessna Business Park & Marathahalli Bridge',
    metroStation: 'KR Puram Metro Feeder',
    distanceToMetroKm: 3.4,
    metroConnectivity: false,
    busStopProximity: '200m to Marathahalli Bridge BMTC Stop',
  },
  Yelahanka: {
    lat: 13.1007,
    lng: 77.5963,
    nearestHub: 'Yelahanka New Town & North Campus Corridor',
    metroStation: 'Yelahanka Transit Corridor',
    distanceToMetroKm: 3.5,
    metroConnectivity: false,
    busStopProximity: '250m to Yelahanka NES BMTC Stop',
  },
  'JP Nagar': {
    lat: 12.9063,
    lng: 77.5857,
    nearestHub: 'JP Nagar 3rd Phase & Bannerghatta Corridor',
    metroStation: 'JP Nagar Metro (Green Line)',
    distanceToMetroKm: 0.9,
    metroConnectivity: true,
    busStopProximity: '180m to JP Nagar 15th Cross Stop',
  },
  Banashankari: {
    lat: 12.9255,
    lng: 77.5468,
    nearestHub: 'PES University & Banashankari BDA Complex',
    metroStation: 'Banashankari Metro (Green Line)',
    distanceToMetroKm: 0.7,
    metroConnectivity: true,
    busStopProximity: '120m to Banashankari TTMC',
  },
  Domlur: {
    lat: 12.9609,
    lng: 77.6387,
    nearestHub: 'EGL Business Park & Indiranagar 100ft Rd',
    metroStation: 'Indiranagar Metro (Purple Line)',
    distanceToMetroKm: 1.5,
    metroConnectivity: true,
    busStopProximity: '150m to Domlur Flyover BMTC Stop',
  },
  'Sarjapur Road': {
    lat: 12.9116,
    lng: 77.6845,
    nearestHub: 'Wipro SEZ & RGA Tech Park',
    metroStation: 'Iblur ORR Feeder',
    distanceToMetroKm: 3.0,
    metroConnectivity: false,
    busStopProximity: '250m to Kaikondrahalli BMTC Stop',
  },
};

export interface GenuinePropertyRecord {
  id: string;
  importedBy: string | null;
  name: string;
  category: 'Student PG' | 'Residential';
  locality: string;
  address: string;
  nearestHub: string;
  rent: number;
  deposit: number;
  residentialBhk: string | null;
  pgRoomSharing: string | null;
  areaSqFt: number;
  furnishing: 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished';
  amenities: string[];
  contactConsent: boolean;
  contactInfo: string;
  sourceName: string;
  sourceUrl: string;
  availabilityConfirmationDate: string;
  isCurrentlyAvailable: boolean;
  availabilityConfirmedAt: string | null;
  verificationStatus: VerificationStatus;
  approvalStatus: ApprovalStatus;
  isPublished: boolean;
  detailsVerifiedBy: string | null;
  detailsVerifiedAt: string | null;
  verificationNotes: string;
  latitude: number;
  longitude: number;
  distanceToHubKm: number;
  transport: Property['transport'];
  communityScore: number;
  communityBreakdown: Property['communityBreakdown'];
  primaryImageUrl: string;
  description: string;
  csvBatchId: string;
  dedupeFingerprint: string;
  normalizedSourceUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface GenuineVerificationLogEntry {
  id: string;
  propertyId: string;
  actorUserId: string | null;
  actionType: 'csv_import' | 'details_verification' | 'availability_update' | 'edit';
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
  notes: string;
  createdAt: string;
}

export interface GenuineCsvNormalizedRow {
  rowNumber: number;
  name: string;
  category: 'Student PG' | 'Residential';
  locality: string;
  address: string;
  nearestHub: string;
  rent: number;
  deposit: number;
  residentialBhk: string | null;
  pgRoomSharing: string | null;
  areaSqFt: number;
  furnishing: 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished';
  amenities: string[];
  contactConsent: boolean;
  contactInfo: string;
  sourceName: string;
  sourceUrl: string;
  availabilityConfirmationDate: string;
  latitude: number | null;
  longitude: number | null;
  coordinatesVerified: boolean;
  description: string;
  dedupeFingerprint: string;
  normalizedSourceUrl: string;
}

export interface GenuineCsvRowPreviewResult {
  rowNumber: number;
  status: 'valid' | 'invalid' | 'duplicate';
  errors: string[];
  warnings?: string[];
  duplicateInfo?: {
    scope: 'existing_database' | 'csv_batch';
    matchedPropertyId?: string;
    matchedPropertyName?: string;
    matchedRowNumber?: number;
    reason: string;
  };
  rawPreview: {
    propertyName: string;
    category: string;
    locality: string;
    rent: string;
    bhkOrRoomSharing: string;
    source: string;
    availabilityConfirmationDate: string;
    latitude?: string;
    longitude?: string;
  };
  normalized?: GenuineCsvNormalizedRow;
}

export interface GenuineCsvPreviewSummary {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  missingHeaders: string[];
  rows: GenuineCsvRowPreviewResult[];
}

export interface GenuineCsvFailedRow {
  rowNumber: number;
  propertyName: string;
  reason: string;
}

export interface GenuineCsvImportSummary {
  batchId: string;
  storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
  preview: GenuineCsvPreviewSummary;
  importedProperties: Property[];
  insertedCount: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  invalidCount: number;
  failedCount: number;
  failedRows: GenuineCsvFailedRow[];
  auditLogRecorded: boolean;
  warnings: string[];
}

export interface GenuineStorageStatus {
  tableReady: boolean;
  storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
  totalCount: number;
  pendingCount: number;
  verifiedCount: number;
  rejectedCount: number;
  confirmedAvailableCount: number;
  reason: string | null;
}

function getDataFilePath(filename: string): string | null {
  const dir = resolveWritableDataDir();
  return dir ? path.join(dir, filename) : null;
}

let inMemoryGenuineRecords: GenuinePropertyRecord[] = [];
let inMemoryGenuineLogs: GenuineVerificationLogEntry[] = [];

function readLocalGenuineRecords(): GenuinePropertyRecord[] {
  const filePath = getDataFilePath('genuine_properties.json');
  if (!filePath) return [...inMemoryGenuineRecords];
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as GenuinePropertyRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalGenuineRecords(records: GenuinePropertyRecord[]): void {
  const filePath = getDataFilePath('genuine_properties.json');
  if (!filePath) {
    inMemoryGenuineRecords = [...records];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(records, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function readLocalGenuineLogs(): GenuineVerificationLogEntry[] {
  const filePath = getDataFilePath('genuine_verification_logs.json');
  if (!filePath) return [...inMemoryGenuineLogs];
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as GenuineVerificationLogEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalGenuineLogs(logs: GenuineVerificationLogEntry[]): void {
  const filePath = getDataFilePath('genuine_verification_logs.json');
  if (!filePath) {
    inMemoryGenuineLogs = [...logs];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(logs, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function isMissingGenuineTableError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('pgrst205') ||
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('relation') ||
    lower.includes('schema cache')
  );
}

export async function checkGenuineTableReady(): Promise<{
  tableReady: boolean;
  reason?: string;
}> {
  if (testOverride.mode === 'mock-supabase' && testOverride.tableReady !== undefined) {
    return {
      tableReady: testOverride.tableReady,
      reason: testOverride.tableReady
        ? undefined
        : testOverride.tableProbeReason || 'Simulated Supabase table unavailable.',
    };
  }

  const client = getGenuineSupabaseClient();
  if (!client) {
    return {
      tableReady: false,
      reason: isSupabaseConfiguredForGenuineStore()
        ? 'Supabase admin client could not be initialized despite configured credentials.'
        : 'Supabase admin client not configured',
    };
  }
  try {
    const { error } = await client.from('genuine_properties').select('id').limit(1);
    if (error) {
      if (isMissingGenuineTableError(error.message)) {
        return {
          tableReady: false,
          reason:
            'Table public.genuine_properties has not been created in Supabase yet. Apply supabase/migrations/003_genuine_properties.sql manually.',
        };
      }
      return { tableReady: false, reason: error.message };
    }
    return { tableReady: true };
  } catch (err: any) {
    return { tableReady: false, reason: err?.message || 'Supabase probe failed' };
  }
}

function formatCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateGenuineCsvTemplate(): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  const sampleRows = [
    [
      'Example GreenLeaf Ladies PG Koramangala',
      'Student PG',
      'Koramangala',
      '14th Main, 4th Block, Koramangala, Bengaluru 560034',
      '11500',
      '20000',
      'Double Sharing',
      'Fully Furnished',
      'High-Speed WiFi; Power Backup; 24/7 Security & CCTV; Food / 3 Meals Included; Daily Housekeeping',
      '',
      'no',
      'Direct Hostel Noticeboard Survey',
      'https://example.org/bengaluru/greenleaf-ladies-pg',
      todayIso,
      '12.9352',
      '77.6245',
      'Christ University & Sony World Junction',
      '180',
      'Walk-in verified details for PG double-sharing room; contact withheld until owner opt-in.',
    ],
    [
      'Example Indiranagar 12th Main 2BHK Flat',
      'Residential',
      'Indiranagar',
      '12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
      '36000',
      '150000',
      '2 BHK',
      'Semi-Furnished',
      'High-Speed WiFi; Covered Parking; Elevator; 24/7 Security & CCTV',
      '+91-98000-00000',
      'yes',
      'Owner Direct Listing Verification',
      'https://example.org/bengaluru/indiranagar-12th-main-2bhk',
      todayIso,
      '12.9784',
      '77.6408',
      'Indiranagar Metro & CMH Road',
      '1080',
      'Owner explicitly consented to list phone contact for prospective tenant enquiries.',
    ],
  ];

  const lines = [
    GENUINE_CSV_ALL_HEADERS.join(','),
    ...sampleRows.map((row) => row.map(formatCsvCell).join(',')),
  ];
  return `${lines.join('\n')}\n`;
}

function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeTextToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildGenuineDedupeFingerprint(
  name: string,
  locality: string,
  address: string
): string {
  const canonical = [
    normalizeTextToken(name),
    normalizeTextToken(locality),
    normalizeTextToken(address),
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function normalizeGenuineSourceUrl(rawUrl: string): string {
  const safe = sanitizeProvenanceUrl(rawUrl);
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    const keptParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (!k.toLowerCase().startsWith('utm_')) {
        keptParams.append(k, v);
      }
    }
    const qs = keptParams.toString();
    return `${parsed.protocol}//${host}${pathname}${qs ? `?${qs}` : ''}`.toLowerCase();
  } catch {
    return safe.toLowerCase();
  }
}

export function parseGenuineConfigurationForCategory(
  category: 'Student PG' | 'Residential',
  rawValue: string
): {
  residentialBhk: string | null;
  pgRoomSharing: string | null;
  error?: string;
} {
  const trimmed = rawValue.trim();
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');

  if (!trimmed) {
    return {
      residentialBhk: null,
      pgRoomSharing: null,
      error:
        category === 'Student PG'
          ? 'bhk_or_room_sharing is required (e.g. Single Sharing, Double Sharing, Triple Sharing).'
          : 'bhk_or_room_sharing is required (e.g. 1 RK, 1 BHK, 2 BHK, 3 BHK).',
    };
  }

  const looksLikeBhk = /\b\d+\s*(bhk|rk)\b/i.test(lower);
  const looksLikePgSharing =
    /\b(single|double|triple|quad|twin|four|4|3|2|1)\s*(sharing|occupancy)\b/i.test(lower) ||
    /\bprivate\s*room\b/i.test(lower) ||
    /\bsharing\b/i.test(lower) ||
    /\bdorm\b/i.test(lower);

  if (category === 'Student PG') {
    if (looksLikeBhk) {
      return {
        residentialBhk: null,
        pgRoomSharing: null,
        error:
          'Student PG listings must use room-sharing options (Single Sharing, Double Sharing, Triple Sharing, 4 Sharing, Private Room) rather than residential BHK values.',
      };
    }

    if (
      lower === 'single sharing' ||
      lower === 'single' ||
      lower === '1 sharing' ||
      lower === 'single occupancy'
    ) {
      return { residentialBhk: null, pgRoomSharing: 'Single Sharing' };
    }
    if (lower === 'private room' || lower === 'single private room') {
      return { residentialBhk: null, pgRoomSharing: 'Private Room' };
    }
    if (
      lower === 'double sharing' ||
      lower === 'double' ||
      lower === '2 sharing' ||
      lower === 'two sharing' ||
      lower === 'twin sharing'
    ) {
      return { residentialBhk: null, pgRoomSharing: 'Double Sharing' };
    }
    if (
      lower === 'triple sharing' ||
      lower === 'triple' ||
      lower === '3 sharing' ||
      lower === 'three sharing'
    ) {
      return { residentialBhk: null, pgRoomSharing: 'Triple Sharing' };
    }
    if (
      lower === '4 sharing' ||
      lower === 'four sharing' ||
      lower === 'quad sharing' ||
      lower === '4-sharing'
    ) {
      return { residentialBhk: null, pgRoomSharing: '4 Sharing' };
    }

    return {
      residentialBhk: null,
      pgRoomSharing: null,
      error: `Invalid PG room sharing "${trimmed}". Use Single Sharing, Double Sharing, Triple Sharing, 4 Sharing, or Private Room.`,
    };
  }

  // Residential flats / houses
  if (looksLikePgSharing) {
    return {
      residentialBhk: null,
      pgRoomSharing: null,
      error:
        'Residential flat/house listings must use residential BHK values (1 RK, 1 BHK, 2 BHK, 3 BHK, 4 BHK) rather than PG room-sharing options.',
    };
  }

  if (/^1\s*rk$/i.test(lower)) {
    return { residentialBhk: '1 RK', pgRoomSharing: null };
  }

  const bhkMatch = lower.match(/^([1-6])\s*bhk$/i);
  if (bhkMatch) {
    return { residentialBhk: `${bhkMatch[1]} BHK`, pgRoomSharing: null };
  }

  return {
    residentialBhk: null,
    pgRoomSharing: null,
    error: `Invalid residential BHK "${trimmed}". Use 1 RK, 1 BHK, 2 BHK, 3 BHK, or 4 BHK.`,
  };
}

function parseFurnishingOption(
  raw: string
): 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished' | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'fully furnished' || lower === 'furnished') return 'Fully Furnished';
  if (lower === 'semi-furnished' || lower === 'semi furnished' || lower === 'semi') {
    return 'Semi-Furnished';
  }
  if (lower === 'unfurnished') return 'Unfurnished';
  return null;
}

function parseConsentFlag(raw: string): boolean | null {
  const lower = raw.trim().toLowerCase();
  if (lower === 'yes' || lower === 'true' || lower === '1' || lower === 'y') return true;
  if (lower === 'no' || lower === 'false' || lower === '0' || lower === 'n' || lower === '') {
    return false;
  }
  return null;
}

function isValidIsoCalendarDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === trimmed;
}

function parseAmenitiesCell(raw: string): string[] {
  const parts = raw
    .split(/[;|]/)
    .flatMap((chunk) => (raw.includes(';') || raw.includes('|') ? [chunk] : chunk.split(',')))
    .map((item) => item.trim())
    .filter(Boolean);
  return normalizeAmenitiesList(parts);
}

function resolveBengaluruLocalityCoordinates(
  locality: string,
  explicitLat?: number | null,
  explicitLng?: number | null
): {
  lat: number;
  lng: number;
  transport: Property['transport'];
  distanceToHubKm: number;
} {
  const canonical = normalizeLocalityName(locality) || locality;
  const profile = BENGALURU_LOCALITY_PROFILES[canonical] || {
    lat: 12.9716,
    lng: 77.5946,
    nearestHub: '',
    metroStation: 'Not verified',
    distanceToMetroKm: -1,
    metroConnectivity: false,
    busStopProximity: 'Not verified',
  };

  const hasExplicitCoords =
    typeof explicitLat === 'number' &&
    Number.isFinite(explicitLat) &&
    typeof explicitLng === 'number' &&
    Number.isFinite(explicitLng);

  return {
    lat: hasExplicitCoords ? Number(explicitLat.toFixed(6)) : profile.lat,
    lng: hasExplicitCoords ? Number(explicitLng.toFixed(6)) : profile.lng,
    distanceToHubKm: -1,
    transport: {
      metroConnectivity: false,
      nearestMetroStation: 'Not verified',
      distanceToMetroKm: -1,
      busStopProximity: 'Not verified',
      cabsAvailability: 'Good',
      transportDataStatus: 'unknown',
    },
  };
}

export function mapGenuineRecordToProperty(
  rec: GenuinePropertyRecord,
  options?: { includeUnconsentedContact?: boolean }
): Property {
  const isConsented = Boolean(rec.contactConsent && rec.contactInfo?.trim());
  const contactInfo = isConsented
    ? rec.contactInfo.trim()
    : options?.includeUnconsentedContact && rec.contactInfo
      ? rec.contactInfo.trim()
      : undefined;

  const base: Property = {
    id: rec.id,
    ownerId: rec.importedBy,
    name: rec.name,
    category: rec.category,
    location: rec.address,
    locality: rec.locality,
    rent: Number(rec.rent),
    deposit: Number(rec.deposit),
    distance:
      rec.distanceToHubKm !== null &&
      rec.distanceToHubKm !== undefined &&
      Number.isFinite(rec.distanceToHubKm)
        ? Number(rec.distanceToHubKm)
        : -1,
    nearestHub: rec.nearestHub || '',
    amenities: Array.isArray(rec.amenities) ? rec.amenities : [],
    transport: rec.transport,
    communityScore: Number(rec.communityScore || 0),
    communityBreakdown: rec.communityBreakdown || {
      safetyAndLighting: 0,
      walkabilityAndTransit: 0,
      socialAndDining: 0,
      civicInfrastructure: 0,
      noiseAndCleanliness: 0,
      status: 'unknown',
    },
    verificationStatus: rec.verificationStatus,
    approvalStatus: rec.approvalStatus,
    isPublished: Boolean(rec.isPublished),
    isPrivate: false,
    dataSourceType: 'verified',
    isSample: false,
    coordinates: [Number(rec.latitude), Number(rec.longitude)],
    imageUrl: rec.primaryImageUrl || CATEGORY_FALLBACK_IMAGES[rec.category],
    description: rec.description || '',
    specs: {
      areaSqFt: Number.isFinite(rec.areaSqFt) && rec.areaSqFt > 0 ? Number(rec.areaSqFt) : 0,
      occupancyOrType:
        rec.category === 'Student PG'
          ? rec.pgRoomSharing || 'Double Sharing'
          : rec.residentialBhk || '2 BHK',
      furnishing: rec.furnishing,
      residentialBhk: rec.category === 'Residential' ? rec.residentialBhk : null,
      pgRoomSharing: rec.category === 'Student PG' ? rec.pgRoomSharing : null,
    },
    sourceDetails: {
      sourceCategory: 'verified_source',
      sourceName: rec.sourceName,
      submitterType: 'verified_partner',
      sourceUrl: rec.sourceUrl,
      communityDataStatus: 'unknown',
      isGenuineManualImport: true,
      availabilityConfirmationDate: rec.availabilityConfirmationDate,
      isCurrentlyAvailable: Boolean(rec.isCurrentlyAvailable),
      ...(rec.availabilityConfirmedAt ? { availabilityConfirmedAt: rec.availabilityConfirmedAt } : {}),
      contactConsent: Boolean(rec.contactConsent),
      ...(contactInfo ? { contactInfo } : {}),
      ...(rec.csvBatchId ? { csvBatchId: rec.csvBatchId } : {}),
      ...(rec.verificationNotes ? { verificationNotes: rec.verificationNotes } : {}),
      ...(rec.detailsVerifiedAt ? { lastVerifiedAt: rec.detailsVerifiedAt } : {}),
      lastUpdatedAt: rec.updatedAt || rec.createdAt,
    },
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    isCustomAdded: true,
  };

  return {
    ...base,
    sourceDetails: normalizePropertySourceDetails(base),
  };
}

function mapSupabaseRowToGenuineRecord(row: Record<string, any>): GenuinePropertyRecord {
  const category: 'Student PG' | 'Residential' =
    row.category === 'Student PG' ? 'Student PG' : 'Residential';
  return {
    id: String(row.id),
    importedBy: row.imported_by ? String(row.imported_by) : null,
    name: String(row.name),
    category,
    locality: String(row.locality),
    address: String(row.address),
    nearestHub: String(row.nearest_hub || ''),
    rent: Number(row.rent),
    deposit: Number(row.deposit || 0),
    residentialBhk: row.residential_bhk ? String(row.residential_bhk) : null,
    pgRoomSharing: row.pg_room_sharing ? String(row.pg_room_sharing) : null,
    areaSqFt: Number(row.area_sq_ft || 0),
    furnishing: row.furnishing as GenuinePropertyRecord['furnishing'],
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    contactConsent: Boolean(row.contact_consent),
    contactInfo: row.contact_consent ? String(row.contact_info || '') : '',
    sourceName: String(row.source_name),
    sourceUrl: String(row.source_url),
    availabilityConfirmationDate: String(row.availability_confirmation_date).slice(0, 10),
    isCurrentlyAvailable: Boolean(row.is_currently_available),
    availabilityConfirmedAt: row.availability_confirmed_at ? String(row.availability_confirmed_at) : null,
    verificationStatus: row.verification_status as VerificationStatus,
    approvalStatus: row.approval_status as ApprovalStatus,
    isPublished: Boolean(row.is_published),
    detailsVerifiedBy: row.details_verified_by ? String(row.details_verified_by) : null,
    detailsVerifiedAt: row.details_verified_at ? String(row.details_verified_at) : null,
    verificationNotes: String(row.verification_notes || ''),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    distanceToHubKm:
      row.distance_to_hub_km !== null &&
      row.distance_to_hub_km !== undefined &&
      Number.isFinite(Number(row.distance_to_hub_km))
        ? Number(row.distance_to_hub_km)
        : -1,
    transport: row.transport as Property['transport'],
    communityScore: Number(row.community_score || 0),
    communityBreakdown: row.community_breakdown as Property['communityBreakdown'],
    primaryImageUrl: String(row.primary_image_url || CATEGORY_FALLBACK_IMAGES[category]),
    description: String(row.description || ''),
    csvBatchId: String(row.csv_batch_id || ''),
    dedupeFingerprint: String(row.dedupe_fingerprint),
    normalizedSourceUrl: String(row.normalized_source_url || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapGenuineRecordToSupabaseRow(rec: GenuinePropertyRecord): Record<string, unknown> {
  const consented = Boolean(rec.contactConsent && rec.contactInfo.trim());
  return {
    id: rec.id,
    imported_by: rec.importedBy,
    name: rec.name,
    category: rec.category,
    locality: rec.locality,
    address: rec.address,
    nearest_hub: rec.nearestHub,
    rent: Math.max(1, Math.round(rec.rent)),
    deposit: Math.max(0, Math.round(rec.deposit)),
    residential_bhk: rec.category === 'Residential' ? rec.residentialBhk : null,
    pg_room_sharing: rec.category === 'Student PG' ? rec.pgRoomSharing : null,
    area_sq_ft: Math.max(0, Math.round(rec.areaSqFt)),
    furnishing: rec.furnishing,
    amenities: rec.amenities,
    contact_consent: consented,
    contact_info: consented ? rec.contactInfo.trim() : '',
    source_name: rec.sourceName,
    source_url: rec.sourceUrl,
    availability_confirmation_date: rec.availabilityConfirmationDate,
    is_currently_available: Boolean(rec.isCurrentlyAvailable),
    availability_confirmed_at: rec.availabilityConfirmedAt,
    verification_status: rec.verificationStatus,
    approval_status: rec.approvalStatus,
    is_published: Boolean(rec.isPublished),
    details_verified_by: rec.detailsVerifiedBy,
    details_verified_at: rec.detailsVerifiedAt,
    verification_notes: rec.verificationNotes,
    latitude: rec.latitude,
    longitude: rec.longitude,
    distance_to_hub_km: rec.distanceToHubKm,
    transport: rec.transport,
    community_score: rec.communityScore,
    community_breakdown: rec.communityBreakdown,
    primary_image_url: rec.primaryImageUrl,
    description: rec.description,
    csv_batch_id: rec.csvBatchId,
    dedupe_fingerprint: rec.dedupeFingerprint,
    normalized_source_url: rec.normalizedSourceUrl,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

async function listAllGenuineRecordsInternal(): Promise<{
  records: GenuinePropertyRecord[];
  storageMode: 'supabase-postgres' | 'local-fallback';
  tableReady: boolean;
  reason?: string;
}> {
  const configured = isSupabaseConfiguredForGenuineStore();
  const probe = await checkGenuineTableReady();

  if (configured) {
    if (!probe.tableReady) {
      throw new GenuinePersistenceError(
        probe.reason ||
          'Supabase PostgreSQL genuine_properties table is unavailable. Refusing silent local fallback.',
        503
      );
    }
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError(
        'Supabase admin client unavailable despite configured environment. Refusing silent local fallback.',
        503
      );
    }
    const { data, error } = await client
      .from('genuine_properties')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) {
      throw new GenuinePersistenceError(
        `Supabase query error on public.genuine_properties: ${error?.message || 'Empty response'}`,
        503
      );
    }

    return {
      records: (data as Record<string, any>[]).map(mapSupabaseRowToGenuineRecord),
      storageMode: 'supabase-postgres',
      tableReady: true,
    };
  }

  return {
    records: readLocalGenuineRecords(),
    storageMode: 'local-fallback',
    tableReady: false,
    reason: probe.reason,
  };
}

export async function getGenuineStorageStatus(): Promise<GenuineStorageStatus> {
  const configured = isSupabaseConfiguredForGenuineStore();
  if (configured) {
    const probe = await checkGenuineTableReady();
    if (!probe.tableReady) {
      return {
        tableReady: false,
        storageMode: 'supabase-unavailable',
        totalCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        rejectedCount: 0,
        confirmedAvailableCount: 0,
        reason: probe.reason || 'Supabase genuine_properties table is unavailable.',
      };
    }
  }

  try {
    const { records, storageMode, tableReady, reason } = await listAllGenuineRecordsInternal();
    let pendingCount = 0;
    let verifiedCount = 0;
    let rejectedCount = 0;
    let confirmedAvailableCount = 0;

    for (const r of records) {
      if (r.verificationStatus === 'Verified' && r.approvalStatus === 'approved' && r.isPublished) {
        verifiedCount += 1;
      } else if (r.verificationStatus === 'Rejected' || r.approvalStatus === 'rejected') {
        rejectedCount += 1;
      } else {
        pendingCount += 1;
      }
      const days = computeDaysSinceIsoDate(r.availabilityConfirmationDate);
      if (r.isCurrentlyAvailable && days !== null && days <= 14) {
        confirmedAvailableCount += 1;
      }
    }

    return {
      tableReady,
      storageMode,
      totalCount: records.length,
      pendingCount,
      verifiedCount,
      rejectedCount,
      confirmedAvailableCount,
      reason: reason || null,
    };
  } catch (err: any) {
    return {
      tableReady: false,
      storageMode: configured ? 'supabase-unavailable' : 'local-fallback',
      totalCount: 0,
      pendingCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      confirmedAvailableCount: 0,
      reason: err?.message || 'Failed reading genuine property storage status.',
    };
  }
}

export async function listPublicGenuineProperties(): Promise<Property[]> {
  const { records } = await listAllGenuineRecordsInternal();
  return records
    .filter(
      (r) =>
        r.isPublished === true &&
        r.approvalStatus === 'approved' &&
        r.verificationStatus === 'Verified'
    )
    .map((r) => mapGenuineRecordToProperty(r, { includeUnconsentedContact: false }));
}

export async function listManageableGenuineProperties(
  actor: UserProfile
): Promise<{
  properties?: Property[];
  storageStatus?: GenuineStorageStatus;
  error?: string;
  status?: number;
}> {
  if (actor.role !== 'admin') {
    return { error: 'Only platform administrators can access imported genuine property records.', status: 403 };
  }
  const { records } = await listAllGenuineRecordsInternal();
  const storageStatus = await getGenuineStorageStatus();
  return {
    properties: records.map((r) => mapGenuineRecordToProperty(r)),
    storageStatus,
    status: 200,
  };
}

export async function getGenuinePropertyByIdForActor(
  id: string,
  actor?: UserProfile | null
): Promise<Property | null> {
  const { records } = await listAllGenuineRecordsInternal();
  const found = records.find((r) => r.id === id);
  if (!found) return null;
  if (
    found.isPublished === true &&
    found.approvalStatus === 'approved' &&
    found.verificationStatus === 'Verified'
  ) {
    return mapGenuineRecordToProperty(found, { includeUnconsentedContact: false });
  }
  if (actor && actor.role === 'admin') {
    return mapGenuineRecordToProperty(found);
  }
  return null;
}

export async function previewGenuineCsvImport(
  csvContent: string,
  options?: { todayIso?: string }
): Promise<GenuineCsvPreviewSummary> {
  if (!csvContent || !csvContent.trim()) {
    return {
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      missingHeaders: [...GENUINE_CSV_REQUIRED_HEADERS],
      rows: [],
    };
  }

  const matrix = parseCsvRfc4180(csvContent);
  const nonEmptyRows = matrix.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length === 0) {
    return {
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      missingHeaders: [...GENUINE_CSV_REQUIRED_HEADERS],
      rows: [],
    };
  }

  const rawHeaders = nonEmptyRows[0].map(normalizeHeaderKey);
  const headerIndexMap = new Map<string, number>();
  rawHeaders.forEach((key, idx) => {
    if (key && !headerIndexMap.has(key)) {
      headerIndexMap.set(key, idx);
    }
  });

  const missingHeaders = GENUINE_CSV_REQUIRED_HEADERS.filter(
    (req) => !headerIndexMap.has(req)
  );
  if (missingHeaders.length > 0) {
    return {
      totalRows: Math.max(0, nonEmptyRows.length - 1),
      validCount: 0,
      invalidCount: Math.max(0, nonEmptyRows.length - 1),
      duplicateCount: 0,
      missingHeaders: [...missingHeaders],
      rows: [],
    };
  }

  const { records: existingRecords } = await listAllGenuineRecordsInternal();
  const existingByFingerprint = new Map<string, GenuinePropertyRecord>();
  const existingBySourceUrl = new Map<string, GenuinePropertyRecord>();
  for (const existing of existingRecords) {
    existingByFingerprint.set(existing.dedupeFingerprint, existing);
    if (existing.normalizedSourceUrl) {
      existingBySourceUrl.set(existing.normalizedSourceUrl, existing);
    }
  }

  const batchByFingerprint = new Map<string, { rowNumber: number; name: string }>();
  const batchBySourceUrl = new Map<string, { rowNumber: number; name: string }>();

  const todayIso = options?.todayIso || new Date().toISOString().slice(0, 10);
  const todayTomorrowMs = Date.parse(`${todayIso}T23:59:59.999Z`);
  const minDateMs = Date.parse('2020-01-01T00:00:00.000Z');

  const dataRows = nonEmptyRows.slice(1);
  const results: GenuineCsvRowPreviewResult[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;

  const getCell = (row: string[], colName: string): string => {
    const idx = headerIndexMap.get(colName);
    if (idx === undefined) return '';
    return String(row[idx] ?? '').trim();
  };

  for (let i = 0; i < dataRows.length; i += 1) {
    const rowNumber = i + 2; // 1-indexed including header row
    const row = dataRows[i];
    const errors: string[] = [];
    const warnings: string[] = [];

    const propertyName = getCell(row, 'property_name');
    const rawCategory = getCell(row, 'category');
    const rawLocality = getCell(row, 'locality');
    const address = getCell(row, 'address');
    const rawRent = getCell(row, 'rent');
    const rawDeposit = getCell(row, 'deposit');
    const rawConfig = getCell(row, 'bhk_or_room_sharing');
    const rawFurnishing = getCell(row, 'furnishing');
    const rawAmenities = getCell(row, 'amenities');
    const rawContact = getCell(row, 'contact');
    const rawContactConsent = getCell(row, 'contact_consent');
    const sourceName = getCell(row, 'source');
    const rawSourceUrl = getCell(row, 'source_url');
    const availabilityDate = getCell(row, 'availability_confirmation_date');
    const rawLat = getCell(row, 'latitude');
    const rawLng = getCell(row, 'longitude');
    const nearestHub = getCell(row, 'nearest_hub');
    const rawAreaSqFt = getCell(row, 'area_sq_ft');
    const description = getCell(row, 'description');

    const rawPreview = {
      propertyName,
      category: rawCategory,
      locality: rawLocality,
      rent: rawRent,
      bhkOrRoomSharing: rawConfig,
      source: sourceName,
      availabilityConfirmationDate: availabilityDate,
      ...(rawLat ? { latitude: rawLat } : {}),
      ...(rawLng ? { longitude: rawLng } : {}),
    };

    if (propertyName.length < 3 || propertyName.length > 160) {
      errors.push('property_name must be between 3 and 160 characters.');
    }

    const normalizedCat = normalizePropertyCategory(rawCategory);
    if (normalizedCat !== 'Student PG' && normalizedCat !== 'Residential') {
      errors.push(
        `category must be "Student PG" or "Residential" (received "${rawCategory || 'empty'}").`
      );
    }

    const locality = normalizeLocalityName(rawLocality);
    if (!locality || locality === 'All Localities' || locality.length < 2) {
      errors.push('Valid Bengaluru locality is required.');
    }

    if (address.length < 5 || address.length > 240) {
      errors.push('address must be between 5 and 240 characters.');
    }

    const rentNum = Number(rawRent.replace(/[₹,\s]/g, ''));
    if (!rawRent || !Number.isFinite(rentNum) || rentNum < 1000 || rentNum > 1_000_000) {
      errors.push('rent must be a finite positive amount between ₹1,000 and ₹10,00,000.');
    }

    const depositClean = rawDeposit.replace(/[₹,\s]/g, '');
    const depositNum = depositClean === '' ? NaN : Number(depositClean);
    if (!Number.isFinite(depositNum) || depositNum < 0 || depositNum > 10_000_000) {
      errors.push('deposit must be a non-negative number (use 0 if no deposit).');
    }

    let residentialBhk: string | null = null;
    let pgRoomSharing: string | null = null;
    if (normalizedCat === 'Student PG' || normalizedCat === 'Residential') {
      const parsedConfig = parseGenuineConfigurationForCategory(normalizedCat, rawConfig);
      if (parsedConfig.error) {
        errors.push(parsedConfig.error);
      } else {
        residentialBhk = parsedConfig.residentialBhk;
        pgRoomSharing = parsedConfig.pgRoomSharing;
      }
    }

    const furnishing = parseFurnishingOption(rawFurnishing);
    if (!furnishing) {
      errors.push(
        `furnishing must be Fully Furnished, Semi-Furnished, or Unfurnished (received "${rawFurnishing || 'empty'}").`
      );
    }

    const amenities = parseAmenitiesCell(rawAmenities);
    if (amenities.length === 0) {
      errors.push('At least one amenity must be listed (separate multiple items with ";").');
    }

    const contactConsent = parseConsentFlag(rawContactConsent);
    if (contactConsent === null) {
      errors.push('contact_consent must be yes/true or no/false.');
    } else {
      if (rawContact && !contactConsent) {
        errors.push(
          'Contact information cannot be imported without explicit contact consent (set contact_consent to yes/true or leave contact blank).'
        );
      }
      if (contactConsent && !rawContact) {
        errors.push('contact_consent is yes/true, so contact information must be provided.');
      }
      if (contactConsent && rawContact) {
        if (rawContact.length < 7 || rawContact.length > 100 || !/^[0-9a-zA-Z+@._\-\s(),/]+$/.test(rawContact)) {
          errors.push('contact contains invalid characters or invalid length.');
        }
      }
    }

    if (sourceName.length < 2 || sourceName.length > 120) {
      errors.push('source must be between 2 and 120 characters.');
    }

    const safeSourceUrl = sanitizeProvenanceUrl(rawSourceUrl);
    if (!safeSourceUrl) {
      errors.push('source_url must be a valid http:// or https:// URL.');
    }

    if (!isValidIsoCalendarDate(availabilityDate)) {
      errors.push('availability_confirmation_date must use YYYY-MM-DD format.');
    } else {
      const dateMs = Date.parse(`${availabilityDate}T00:00:00.000Z`);
      if (dateMs > todayTomorrowMs) {
        errors.push('availability_confirmation_date cannot be in the future.');
      } else if (dateMs < minDateMs) {
        errors.push('availability_confirmation_date cannot be earlier than 2020-01-01.');
      }
    }

    let parsedLat: number | null = null;
    let parsedLng: number | null = null;
    let coordinatesVerified = false;
    if (rawLat !== '' || rawLng !== '') {
      if (rawLat === '' || rawLng === '') {
        errors.push('Both latitude and longitude must be provided together.');
      } else {
        const latNum = Number(rawLat);
        const lngNum = Number(rawLng);
        if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
          errors.push('latitude and longitude must be valid decimal coordinates.');
        } else if (latNum < 12.6 || latNum > 13.35 || lngNum < 77.25 || lngNum > 78.0) {
          errors.push(
            'latitude/longitude must fall within Bengaluru urban bounds (lat 12.60–13.35, lng 77.25–78.00).'
          );
        } else {
          parsedLat = Number(latNum.toFixed(6));
          parsedLng = Number(lngNum.toFixed(6));
          coordinatesVerified = true;
        }
      }
    } else {
      warnings.push('Exact latitude/longitude omitted; locality center coordinates will be used on map.');
    }

    let areaSqFt = 0;
    if (rawAreaSqFt) {
      const parsedArea = Number(rawAreaSqFt.replace(/,/g, ''));
      if (!Number.isFinite(parsedArea) || parsedArea < 50 || parsedArea > 20000) {
        errors.push('area_sq_ft must be between 50 and 20,000 when provided.');
      } else {
        areaSqFt = Math.round(parsedArea);
      }
    }

    if (errors.length > 0) {
      invalidCount += 1;
      results.push({
        rowNumber,
        status: 'invalid',
        errors,
        rawPreview,
      });
      continue;
    }

    const safeCategory = normalizedCat as 'Student PG' | 'Residential';
    const dedupeFingerprint = buildGenuineDedupeFingerprint(propertyName, locality, address);
    const normalizedUrl = normalizeGenuineSourceUrl(safeSourceUrl!);

    const dbFpMatch = existingByFingerprint.get(dedupeFingerprint);
    const dbUrlMatch = normalizedUrl ? existingBySourceUrl.get(normalizedUrl) : undefined;
    const batchFpMatch = batchByFingerprint.get(dedupeFingerprint);
    const batchUrlMatch = normalizedUrl ? batchBySourceUrl.get(normalizedUrl) : undefined;

    if (dbFpMatch || dbUrlMatch) {
      const matched = dbFpMatch || dbUrlMatch!;
      duplicateCount += 1;
      results.push({
        rowNumber,
        status: 'duplicate',
        errors: [],
        duplicateInfo: {
          scope: 'existing_database',
          matchedPropertyId: matched.id,
          matchedPropertyName: matched.name,
          reason: dbFpMatch
            ? `Matches existing genuine listing "${matched.name}" (${matched.id}) by name, locality, and address.`
            : `Matches existing genuine listing "${matched.name}" (${matched.id}) by source_url.`,
        },
        rawPreview,
      });
      continue;
    }

    if (batchFpMatch || batchUrlMatch) {
      const matched = batchFpMatch || batchUrlMatch!;
      duplicateCount += 1;
      results.push({
        rowNumber,
        status: 'duplicate',
        errors: [],
        duplicateInfo: {
          scope: 'csv_batch',
          matchedRowNumber: matched.rowNumber,
          matchedPropertyName: matched.name,
          reason: batchFpMatch
            ? `Duplicate of CSV row ${matched.rowNumber} ("${matched.name}") by name, locality, and address.`
            : `Duplicate of CSV row ${matched.rowNumber} ("${matched.name}") by source_url.`,
        },
        rawPreview,
      });
      continue;
    }

    batchByFingerprint.set(dedupeFingerprint, { rowNumber, name: propertyName });
    if (normalizedUrl) {
      batchBySourceUrl.set(normalizedUrl, { rowNumber, name: propertyName });
    }

    validCount += 1;
    results.push({
      rowNumber,
      status: 'valid',
      errors: [],
      ...(warnings.length > 0 ? { warnings } : {}),
      rawPreview,
      normalized: {
        rowNumber,
        name: propertyName,
        category: safeCategory,
        locality,
        address,
        nearestHub: nearestHub.trim(),
        rent: Math.round(rentNum),
        deposit: Math.round(depositNum),
        residentialBhk,
        pgRoomSharing,
        areaSqFt,
        furnishing: furnishing!,
        amenities,
        contactConsent: Boolean(contactConsent),
        contactInfo: contactConsent ? rawContact : '',
        sourceName,
        sourceUrl: safeSourceUrl!,
        availabilityConfirmationDate: availabilityDate,
        latitude: parsedLat,
        longitude: parsedLng,
        coordinatesVerified,
        description:
          description ||
          `${safeCategory} (${safeCategory === 'Student PG' ? pgRoomSharing : residentialBhk}) in ${locality} — collected from ${sourceName}.`,
        dedupeFingerprint,
        normalizedSourceUrl: normalizedUrl,
      },
    });
  }

  return {
    totalRows: dataRows.length,
    validCount,
    invalidCount,
    duplicateCount,
    missingHeaders: [],
    rows: results,
  };
}

export async function importGenuineCsvRows(
  csvContent: string,
  actor: UserProfile,
  options?: { todayIso?: string }
): Promise<{ result?: GenuineCsvImportSummary; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return {
      error: 'Only platform administrators can import genuine CSV property listings.',
      status: 403,
    };
  }

  const preview = await previewGenuineCsvImport(csvContent, options);
  if (preview.missingHeaders.length > 0) {
    return {
      error: `CSV is missing required column(s): ${preview.missingHeaders.join(', ')}.`,
      status: 400,
    };
  }

  const validRows = preview.rows
    .filter((r): r is GenuineCsvRowPreviewResult & { normalized: GenuineCsvNormalizedRow } =>
      r.status === 'valid' && Boolean(r.normalized)
    )
    .map((r) => r.normalized);

  const batchId = `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const now = new Date().toISOString();
  const stagedItems = validRows.map((row) => {
    const id = `${GENUINE_PROPERTY_ID_PREFIX}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const geo = resolveBengaluruLocalityCoordinates(row.locality, row.latitude, row.longitude);

    // Crucial safety invariants:
    // 1. Newly imported rows ALWAYS start as Pending Audit / pending / unpublished.
    // 2. isCurrentlyAvailable is NEVER assumed true on import.
    // 3. Contact info is stored ONLY when contactConsent === true.
    // 4. Transport distances & community scores remain 'unknown' (never invented).
    const record: GenuinePropertyRecord = {
      id,
      importedBy: actor.id,
      name: row.name,
      category: row.category,
      locality: row.locality,
      address: row.address,
      nearestHub: row.nearestHub,
      rent: row.rent,
      deposit: row.deposit,
      residentialBhk: row.category === 'Residential' ? row.residentialBhk : null,
      pgRoomSharing: row.category === 'Student PG' ? row.pgRoomSharing : null,
      areaSqFt: row.areaSqFt,
      furnishing: row.furnishing,
      amenities: row.amenities,
      contactConsent: row.contactConsent,
      contactInfo: row.contactConsent ? row.contactInfo : '',
      sourceName: row.sourceName,
      sourceUrl: row.sourceUrl,
      availabilityConfirmationDate: row.availabilityConfirmationDate,
      isCurrentlyAvailable: false,
      availabilityConfirmedAt: null,
      verificationStatus: 'Pending Audit',
      approvalStatus: 'pending',
      isPublished: false,
      detailsVerifiedBy: null,
      detailsVerifiedAt: null,
      verificationNotes: `Imported in CSV batch ${batchId}; awaiting Admin verification of details and source.`,
      latitude: geo.lat,
      longitude: geo.lng,
      distanceToHubKm: geo.distanceToHubKm,
      transport: geo.transport,
      communityScore: 0,
      communityBreakdown: {
        safetyAndLighting: 0,
        walkabilityAndTransit: 0,
        socialAndDining: 0,
        civicInfrastructure: 0,
        noiseAndCleanliness: 0,
        status: 'unknown',
      },
      primaryImageUrl: CATEGORY_FALLBACK_IMAGES[row.category],
      description: row.description,
      csvBatchId: batchId,
      dedupeFingerprint: row.dedupeFingerprint,
      normalizedSourceUrl: row.normalizedSourceUrl,
      createdAt: now,
      updatedAt: now,
    };
    return { rowNumber: row.rowNumber, record };
  });

  if (stagedItems.length === 0) {
    const status = await getGenuineStorageStatus();
    return {
      result: {
        batchId,
        storageMode: status.storageMode,
        preview,
        importedProperties: [],
        insertedCount: 0,
        importedCount: 0,
        skippedCount: preview.invalidCount + preview.duplicateCount,
        duplicateCount: preview.duplicateCount,
        invalidCount: preview.invalidCount,
        failedCount: 0,
        failedRows: [],
        auditLogRecorded: true,
        warnings: [],
      },
      status: 200,
    };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  let insertedRecords: GenuinePropertyRecord[] = [];
  const failedRows: GenuineCsvFailedRow[] = [];
  const warnings: string[] = [];
  let auditLogRecorded = true;
  let storageMode: GenuineCsvImportSummary['storageMode'] = 'local-fallback';

  if (configured) {
    const probe = await checkGenuineTableReady();
    if (!probe.tableReady) {
      throw new GenuinePersistenceError(
        probe.reason ||
          'Supabase genuine_properties table is unavailable. CSV import aborted without local fallback.',
        503
      );
    }
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError(
        'Supabase admin client unavailable. CSV import aborted without local fallback.',
        503
      );
    }

    storageMode = 'supabase-postgres';
    const payloadRows = stagedItems.map((item) => mapGenuineRecordToSupabaseRow(item.record));
    const { error: batchInsertErr } = await client
      .from('genuine_properties')
      .insert(payloadRows);

    if (!batchInsertErr) {
      insertedRecords = stagedItems.map((item) => item.record);
    } else {
      // If table/connection-level error, abort cleanly without misleading partial writes
      const errMsg = String(batchInsertErr.message || '');
      if (
        isMissingGenuineTableError(errMsg) ||
        /fetch failed|network|ECONN|ETIMEDOUT|JWT|permission denied|row-level security/i.test(errMsg)
      ) {
        throw new GenuinePersistenceError(
          `Supabase persistence failed during batch CSV import (${batchId}): ${errMsg}`,
          503
        );
      }

      // Recoverable row-by-row processing for partial failures (e.g., unique conflict or row constraint)
      warnings.push(
        `Bulk batch insert encountered an error (${errMsg}); switched to recoverable row-by-row persistence for batch ${batchId}.`
      );
      for (const item of stagedItems) {
        const { error: singleErr } = await client
          .from('genuine_properties')
          .insert([mapGenuineRecordToSupabaseRow(item.record)]);
        if (!singleErr) {
          insertedRecords.push(item.record);
        } else {
          failedRows.push({
            rowNumber: item.rowNumber,
            propertyName: item.record.name,
            reason: singleErr.message || 'Row insert failed in Supabase.',
          });
        }
      }
    }

    if (insertedRecords.length === 0 && failedRows.length > 0) {
      return {
        error: `All ${failedRows.length} valid CSV row(s) failed to persist in Supabase (batch ${batchId}): ${failedRows
          .map((f) => `Row ${f.rowNumber} (${f.propertyName}): ${f.reason}`)
          .join('; ')}`,
        status: 500,
      };
    }

    if (insertedRecords.length > 0) {
      const logRows = insertedRecords.map((rec) => ({
        genuine_property_id: rec.id,
        actor_user_id: actor.id,
        action_type: 'csv_import',
        previous_status: null,
        new_status: 'Pending Audit',
        previous_approval: null,
        new_approval: 'pending',
        notes: `CSV import batch ${batchId} (${rec.sourceName}). Details/source pending Admin audit; live availability unconfirmed.`,
      }));
      const { error: logErr } = await client.from('genuine_verification_logs').insert(logRows);
      if (logErr) {
        auditLogRecorded = false;
        warnings.push(
          `Properties persisted in batch ${batchId}, but genuine_verification_logs write failed: ${logErr.message}`
        );
      }
    }
  } else {
    insertedRecords = stagedItems.map((item) => item.record);
    const existing = readLocalGenuineRecords();
    writeLocalGenuineRecords([...insertedRecords, ...existing]);

    const logs = readLocalGenuineLogs();
    const addedLogs: GenuineVerificationLogEntry[] = insertedRecords.map((rec) => ({
      id: `GLOG-${crypto.randomUUID()}`,
      propertyId: rec.id,
      actorUserId: actor.id,
      actionType: 'csv_import',
      previousStatus: null,
      newStatus: 'Pending Audit',
      previousApproval: null,
      newApproval: 'pending',
      notes: `CSV import batch ${batchId} (${rec.sourceName}). Details/source pending Admin audit; live availability unconfirmed.`,
      createdAt: now,
    }));
    writeLocalGenuineLogs([...addedLogs, ...logs]);
  }

  return {
    result: {
      batchId,
      storageMode,
      preview,
      importedProperties: insertedRecords.map((r) => mapGenuineRecordToProperty(r)),
      insertedCount: insertedRecords.length,
      importedCount: insertedRecords.length,
      skippedCount: preview.invalidCount + preview.duplicateCount,
      duplicateCount: preview.duplicateCount,
      invalidCount: preview.invalidCount,
      failedCount: failedRows.length,
      failedRows,
      auditLogRecorded,
      warnings,
    },
    status: failedRows.length > 0 ? 207 : 201,
  };
}

export interface UpdateGenuinePropertyPayload {
  name?: string;
  category?: 'Student PG' | 'Residential';
  locality?: string;
  address?: string;
  nearestHub?: string;
  rent?: number;
  deposit?: number;
  bhkOrRoomSharing?: string;
  areaSqFt?: number;
  furnishing?: 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished';
  amenities?: string[];
  contactConsent?: boolean;
  contactInfo?: string;
  sourceName?: string;
  sourceUrl?: string;
  availabilityConfirmationDate?: string;
  latitude?: number | null;
  longitude?: number | null;
  description?: string;
  notes?: string;
}

export async function updateGenuinePropertyByAdmin(
  propertyId: string,
  payload: UpdateGenuinePropertyPayload,
  actor: UserProfile
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return {
      error: 'Only platform administrators can edit genuine property listings.',
      status: 403,
    };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  const { records } = await listAllGenuineRecordsInternal();
  const existing = records.find((r) => r.id === propertyId);
  if (!existing) {
    return { error: 'Genuine property listing not found.', status: 404 };
  }

  const nextName = payload.name !== undefined ? String(payload.name).trim() : existing.name;
  if (nextName.length < 3 || nextName.length > 160) {
    return { error: 'name must be between 3 and 160 characters.', status: 400 };
  }

  const nextCategory =
    payload.category !== undefined
      ? (normalizePropertyCategory(payload.category) as 'Student PG' | 'Residential' | null)
      : existing.category;
  if (nextCategory !== 'Student PG' && nextCategory !== 'Residential') {
    return { error: 'category must be "Student PG" or "Residential".', status: 400 };
  }

  const nextLocality =
    payload.locality !== undefined
      ? normalizeLocalityName(String(payload.locality))
      : existing.locality;
  if (!nextLocality || nextLocality === 'All Localities' || nextLocality.length < 2) {
    return { error: 'Valid Bengaluru locality is required.', status: 400 };
  }

  const nextAddress =
    payload.address !== undefined ? String(payload.address).trim() : existing.address;
  if (nextAddress.length < 5 || nextAddress.length > 240) {
    return { error: 'address must be between 5 and 240 characters.', status: 400 };
  }

  const nextRent = payload.rent !== undefined ? Number(payload.rent) : existing.rent;
  if (!Number.isFinite(nextRent) || nextRent < 1000 || nextRent > 1_000_000) {
    return { error: 'rent must be between ₹1,000 and ₹10,00,000.', status: 400 };
  }

  const nextDeposit = payload.deposit !== undefined ? Number(payload.deposit) : existing.deposit;
  if (!Number.isFinite(nextDeposit) || nextDeposit < 0 || nextDeposit > 10_000_000) {
    return { error: 'deposit must be a non-negative number.', status: 400 };
  }

  const rawConfig =
    payload.bhkOrRoomSharing !== undefined
      ? String(payload.bhkOrRoomSharing)
      : nextCategory === 'Student PG'
        ? existing.pgRoomSharing || ''
        : existing.residentialBhk || '';
  const parsedConfig = parseGenuineConfigurationForCategory(nextCategory, rawConfig);
  if (parsedConfig.error) {
    return { error: parsedConfig.error, status: 400 };
  }

  const nextFurnishing =
    payload.furnishing !== undefined
      ? parseFurnishingOption(String(payload.furnishing))
      : existing.furnishing;
  if (!nextFurnishing) {
    return {
      error: 'furnishing must be Fully Furnished, Semi-Furnished, or Unfurnished.',
      status: 400,
    };
  }

  const nextAmenities =
    payload.amenities !== undefined
      ? normalizeAmenitiesList(Array.isArray(payload.amenities) ? payload.amenities : [])
      : existing.amenities;
  if (nextAmenities.length === 0) {
    return { error: 'At least one amenity must be listed.', status: 400 };
  }

  const nextConsent =
    payload.contactConsent !== undefined ? Boolean(payload.contactConsent) : existing.contactConsent;
  const nextContact =
    payload.contactInfo !== undefined ? String(payload.contactInfo).trim() : existing.contactInfo;
  if (!nextConsent && nextContact) {
    return {
      error: 'Contact information cannot be saved without explicit contact consent.',
      status: 400,
    };
  }
  if (nextConsent && !nextContact) {
    return {
      error: 'contactInfo is required when contactConsent is enabled.',
      status: 400,
    };
  }
  if (
    nextConsent &&
    (nextContact.length < 7 || nextContact.length > 100 || !/^[0-9a-zA-Z+@._\-\s(),/]+$/.test(nextContact))
  ) {
    return { error: 'contactInfo contains invalid characters or invalid length.', status: 400 };
  }

  const nextSourceName =
    payload.sourceName !== undefined ? String(payload.sourceName).trim() : existing.sourceName;
  if (nextSourceName.length < 2 || nextSourceName.length > 120) {
    return { error: 'sourceName must be between 2 and 120 characters.', status: 400 };
  }

  const rawUrl = payload.sourceUrl !== undefined ? String(payload.sourceUrl) : existing.sourceUrl;
  const safeUrl = sanitizeProvenanceUrl(rawUrl);
  if (!safeUrl) {
    return { error: 'sourceUrl must be a valid http:// or https:// URL.', status: 400 };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextAvailDate =
    payload.availabilityConfirmationDate !== undefined
      ? String(payload.availabilityConfirmationDate).trim()
      : existing.availabilityConfirmationDate;
  if (!isValidIsoCalendarDate(nextAvailDate)) {
    return { error: 'availabilityConfirmationDate must use YYYY-MM-DD format.', status: 400 };
  }
  if (Date.parse(`${nextAvailDate}T00:00:00.000Z`) > Date.parse(`${todayIso}T23:59:59.999Z`)) {
    return { error: 'availabilityConfirmationDate cannot be in the future.', status: 400 };
  }

  let nextArea = existing.areaSqFt;
  if (payload.areaSqFt !== undefined) {
    const parsedArea = Number(payload.areaSqFt);
    if (!Number.isFinite(parsedArea) || parsedArea < 0 || parsedArea > 20000) {
      return { error: 'areaSqFt must be between 0 and 20,000.', status: 400 };
    }
    nextArea = Math.round(parsedArea);
  }

  let nextLat = existing.latitude;
  let nextLng = existing.longitude;
  if (payload.latitude !== undefined || payload.longitude !== undefined) {
    if (
      payload.latitude === null ||
      payload.longitude === null ||
      payload.latitude === undefined ||
      payload.longitude === undefined
    ) {
      return { error: 'Both latitude and longitude must be provided together.', status: 400 };
    }
    const latNum = Number(payload.latitude);
    const lngNum = Number(payload.longitude);
    if (
      !Number.isFinite(latNum) ||
      !Number.isFinite(lngNum) ||
      latNum < 12.6 ||
      latNum > 13.35 ||
      lngNum < 77.25 ||
      lngNum > 78.0
    ) {
      return {
        error: 'latitude/longitude must fall within Bengaluru urban bounds (lat 12.60–13.35, lng 77.25–78.00).',
        status: 400,
      };
    }
    nextLat = Number(latNum.toFixed(6));
    nextLng = Number(lngNum.toFixed(6));
  }

  const nextFingerprint = buildGenuineDedupeFingerprint(nextName, nextLocality, nextAddress);
  const nextNormalizedUrl = normalizeGenuineSourceUrl(safeUrl);
  const conflict = records.find(
    (r) =>
      r.id !== propertyId &&
      (r.dedupeFingerprint === nextFingerprint ||
        (nextNormalizedUrl && r.normalizedSourceUrl === nextNormalizedUrl))
  );
  if (conflict) {
    return {
      error: `Edited details conflict with existing genuine listing "${conflict.name}" (${conflict.id}).`,
      status: 409,
    };
  }

  const now = new Date().toISOString();
  const nextNearestHub =
    payload.nearestHub !== undefined ? String(payload.nearestHub).trim() : existing.nearestHub;
  const nextDescription =
    payload.description !== undefined ? String(payload.description).trim() : existing.description;

  // Editing an already-published or rejected listing returns it to Pending Audit for explicit Admin re-approval.
  const nextVerification: VerificationStatus = 'Pending Audit';
  const nextApproval: ApprovalStatus = 'pending';
  const nextPublished = false;
  const editNotes =
    payload.notes?.trim() ||
    'Admin edited genuine listing details; queued for explicit re-verification before publication.';

  const updatedRecord: GenuinePropertyRecord = {
    ...existing,
    name: nextName,
    category: nextCategory,
    locality: nextLocality,
    address: nextAddress,
    nearestHub: nextNearestHub,
    rent: Math.round(nextRent),
    deposit: Math.round(nextDeposit),
    residentialBhk: parsedConfig.residentialBhk,
    pgRoomSharing: parsedConfig.pgRoomSharing,
    areaSqFt: nextArea,
    furnishing: nextFurnishing,
    amenities: nextAmenities,
    contactConsent: nextConsent,
    contactInfo: nextConsent ? nextContact : '',
    sourceName: nextSourceName,
    sourceUrl: safeUrl,
    availabilityConfirmationDate: nextAvailDate,
    verificationStatus: nextVerification,
    approvalStatus: nextApproval,
    isPublished: nextPublished,
    detailsVerifiedBy: null,
    detailsVerifiedAt: null,
    verificationNotes: editNotes,
    latitude: nextLat,
    longitude: nextLng,
    description: nextDescription,
    dedupeFingerprint: nextFingerprint,
    normalizedSourceUrl: nextNormalizedUrl,
    updatedAt: now,
  };

  if (configured) {
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError('Supabase admin client unavailable.', 503);
    }

    const { data, error } = await client
      .from('genuine_properties')
      .update(mapGenuineRecordToSupabaseRow(updatedRecord))
      .eq('id', propertyId)
      .select('*')
      .single();

    if (error || !data) {
      return {
        error: `Failed to update genuine listing in Supabase: ${error?.message || 'Empty response'}`,
        status: 500,
      };
    }

    const { error: logErr } = await client.from('genuine_verification_logs').insert({
      genuine_property_id: propertyId,
      actor_user_id: actor.id,
      action_type: 'edit',
      previous_status: existing.verificationStatus,
      new_status: nextVerification,
      previous_approval: existing.approvalStatus,
      new_approval: nextApproval,
      notes: editNotes,
    });
    if (logErr) {
      return {
        error: `Listing updated, but failed writing edit audit log to Supabase: ${logErr.message}`,
        status: 500,
      };
    }

    return {
      property: mapGenuineRecordToProperty(mapSupabaseRowToGenuineRecord(data)),
      status: 200,
    };
  }

  const local = readLocalGenuineRecords();
  writeLocalGenuineRecords(local.map((r) => (r.id === propertyId ? updatedRecord : r)));

  const logs = readLocalGenuineLogs();
  logs.unshift({
    id: `GLOG-${crypto.randomUUID()}`,
    propertyId,
    actorUserId: actor.id,
    actionType: 'edit',
    previousStatus: existing.verificationStatus,
    newStatus: nextVerification,
    previousApproval: existing.approvalStatus,
    newApproval: nextApproval,
    notes: editNotes,
    createdAt: now,
  });
  writeLocalGenuineLogs(logs);

  return { property: mapGenuineRecordToProperty(updatedRecord), status: 200 };
}

export async function verifyGenuinePropertyByAdmin(
  propertyId: string,
  decision: 'approve' | 'reject' | 'changes_requested' | 'pending',
  actor: UserProfile,
  notes = ''
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return {
      error: 'Only platform administrators can verify genuine property details and sources.',
      status: 403,
    };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  const { records } = await listAllGenuineRecordsInternal();
  const existing = records.find((r) => r.id === propertyId);
  if (!existing) {
    return { error: 'Genuine property listing not found.', status: 404 };
  }

  let nextVerification: VerificationStatus = 'Pending Audit';
  let nextApproval: ApprovalStatus = 'pending';
  let nextPublished = false;
  // IMPORTANT: Verifying property details & source NEVER flips isCurrentlyAvailable to true!
  let nextIsAvailable = existing.isCurrentlyAvailable;

  if (decision === 'approve') {
    nextVerification = 'Verified';
    nextApproval = 'approved';
    nextPublished = true;
  } else if (decision === 'reject') {
    nextVerification = 'Rejected';
    nextApproval = 'rejected';
    nextPublished = false;
    nextIsAvailable = false;
  } else if (decision === 'changes_requested') {
    nextVerification = 'Pending Audit';
    nextApproval = 'changes_requested';
    nextPublished = false;
  } else if (decision === 'pending') {
    nextVerification = 'Pending Audit';
    nextApproval = 'pending';
    nextPublished = false;
  } else {
    return { error: 'Invalid verification decision.', status: 400 };
  }

  const now = new Date().toISOString();
  const cleanNotes =
    notes.trim() ||
    (decision === 'approve'
      ? 'Admin verified property details and source reference. Live availability remains separately tracked.'
      : `Admin moderation decision: ${decision}.`);

  const updatedRecord: GenuinePropertyRecord = {
    ...existing,
    verificationStatus: nextVerification,
    approvalStatus: nextApproval,
    isPublished: nextPublished,
    isCurrentlyAvailable: nextIsAvailable,
    detailsVerifiedBy: decision === 'approve' ? actor.id : null,
    detailsVerifiedAt: decision === 'approve' ? now : null,
    verificationNotes: cleanNotes,
    updatedAt: now,
  };

  if (configured) {
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError('Supabase admin client unavailable.', 503);
    }

    const { data, error } = await client
      .from('genuine_properties')
      .update({
        verification_status: nextVerification,
        approval_status: nextApproval,
        is_published: nextPublished,
        is_currently_available: nextIsAvailable,
        details_verified_by: updatedRecord.detailsVerifiedBy,
        details_verified_at: updatedRecord.detailsVerifiedAt,
        verification_notes: cleanNotes,
        updated_at: now,
      })
      .eq('id', propertyId)
      .select('*')
      .single();

    if (error || !data) {
      return {
        error: `Failed to update genuine listing verification in Supabase: ${error?.message || 'Empty response'}`,
        status: 500,
      };
    }

    const { error: logErr } = await client.from('genuine_verification_logs').insert({
      genuine_property_id: propertyId,
      actor_user_id: actor.id,
      action_type: 'details_verification',
      previous_status: existing.verificationStatus,
      new_status: nextVerification,
      previous_approval: existing.approvalStatus,
      new_approval: nextApproval,
      notes: cleanNotes,
    });
    if (logErr) {
      return {
        error: `Verification decision saved, but failed writing audit log to Supabase: ${logErr.message}`,
        status: 500,
      };
    }

    return {
      property: mapGenuineRecordToProperty(mapSupabaseRowToGenuineRecord(data)),
      status: 200,
    };
  }

  const local = readLocalGenuineRecords();
  writeLocalGenuineRecords(local.map((r) => (r.id === propertyId ? updatedRecord : r)));

  const logs = readLocalGenuineLogs();
  logs.unshift({
    id: `GLOG-${crypto.randomUUID()}`,
    propertyId,
    actorUserId: actor.id,
    actionType: 'details_verification',
    previousStatus: existing.verificationStatus,
    newStatus: nextVerification,
    previousApproval: existing.approvalStatus,
    newApproval: nextApproval,
    notes: cleanNotes,
    createdAt: now,
  });
  writeLocalGenuineLogs(logs);

  return { property: mapGenuineRecordToProperty(updatedRecord), status: 200 };
}

export async function updateGenuineAvailabilityByAdmin(
  propertyId: string,
  payload: {
    isCurrentlyAvailable: boolean;
    availabilityConfirmationDate?: string;
    notes?: string;
  },
  actor: UserProfile
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return {
      error: 'Only platform administrators can update live availability confirmation.',
      status: 403,
    };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  const { records } = await listAllGenuineRecordsInternal();
  const existing = records.find((r) => r.id === propertyId);
  if (!existing) {
    return { error: 'Genuine property listing not found.', status: 404 };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextDate = payload.availabilityConfirmationDate?.trim() || todayIso;
  if (!isValidIsoCalendarDate(nextDate)) {
    return { error: 'availabilityConfirmationDate must be in YYYY-MM-DD format.', status: 400 };
  }
  if (Date.parse(`${nextDate}T00:00:00.000Z`) > Date.parse(`${todayIso}T23:59:59.999Z`)) {
    return { error: 'availabilityConfirmationDate cannot be in the future.', status: 400 };
  }

  const now = new Date().toISOString();
  const isAvailable = Boolean(payload.isCurrentlyAvailable);
  const cleanNotes =
    payload.notes?.trim() ||
    (isAvailable
      ? `Admin explicitly confirmed live availability on ${nextDate}.`
      : `Admin marked live availability as unconfirmed (${nextDate}).`);

  const updatedRecord: GenuinePropertyRecord = {
    ...existing,
    isCurrentlyAvailable: isAvailable,
    availabilityConfirmationDate: nextDate,
    availabilityConfirmedAt: isAvailable ? now : null,
    updatedAt: now,
  };

  if (configured) {
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError('Supabase admin client unavailable.', 503);
    }
    const { data, error } = await client
      .from('genuine_properties')
      .update({
        is_currently_available: isAvailable,
        availability_confirmation_date: nextDate,
        availability_confirmed_at: updatedRecord.availabilityConfirmedAt,
        updated_at: now,
      })
      .eq('id', propertyId)
      .select('*')
      .single();

    if (error || !data) {
      return {
        error: `Failed to update availability status in Supabase: ${error?.message || 'Empty response'}`,
        status: 500,
      };
    }

    const { error: logErr } = await client.from('genuine_verification_logs').insert({
      genuine_property_id: propertyId,
      actor_user_id: actor.id,
      action_type: 'availability_update',
      previous_status: existing.verificationStatus,
      new_status: existing.verificationStatus,
      previous_approval: existing.approvalStatus,
      new_approval: existing.approvalStatus,
      notes: cleanNotes,
    });
    if (logErr) {
      return {
        error: `Availability updated, but failed writing audit log to Supabase: ${logErr.message}`,
        status: 500,
      };
    }

    return {
      property: mapGenuineRecordToProperty(mapSupabaseRowToGenuineRecord(data)),
      status: 200,
    };
  }

  const local = readLocalGenuineRecords();
  writeLocalGenuineRecords(local.map((r) => (r.id === propertyId ? updatedRecord : r)));

  const logs = readLocalGenuineLogs();
  logs.unshift({
    id: `GLOG-${crypto.randomUUID()}`,
    propertyId,
    actorUserId: actor.id,
    actionType: 'availability_update',
    previousStatus: existing.verificationStatus,
    newStatus: existing.verificationStatus,
    previousApproval: existing.approvalStatus,
    newApproval: existing.approvalStatus,
    notes: cleanNotes,
    createdAt: now,
  });
  writeLocalGenuineLogs(logs);

  return { property: mapGenuineRecordToProperty(updatedRecord), status: 200 };
}

export async function listGenuineVerificationLogs(
  propertyId: string,
  actor: UserProfile
): Promise<{ logs?: GenuineVerificationLogEntry[]; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return { error: 'Only platform administrators can view genuine verification logs.', status: 403 };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  if (configured) {
    const probe = await checkGenuineTableReady();
    if (!probe.tableReady) {
      throw new GenuinePersistenceError(
        probe.reason || 'Supabase genuine_verification_logs table is unavailable.',
        503
      );
    }
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError('Supabase admin client unavailable.', 503);
    }
    const { data, error } = await client
      .from('genuine_verification_logs')
      .select('*')
      .eq('genuine_property_id', propertyId)
      .order('created_at', { ascending: false });

    if (error) {
      return { error: `Failed to load genuine verification audit logs: ${error.message}`, status: 500 };
    }

    return {
      logs: (data || []).map((row: Record<string, any>) => ({
        id: String(row.id),
        propertyId: String(row.genuine_property_id),
        actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
        actionType: row.action_type as GenuineVerificationLogEntry['actionType'],
        previousStatus: row.previous_status ? String(row.previous_status) : null,
        newStatus: String(row.new_status),
        previousApproval: row.previous_approval ? String(row.previous_approval) : null,
        newApproval: String(row.new_approval),
        notes: String(row.notes || ''),
        createdAt: String(row.created_at),
      })),
      status: 200,
    };
  }

  return {
    logs: readLocalGenuineLogs().filter((l) => l.propertyId === propertyId),
    status: 200,
  };
}

export async function deleteGenuinePropertyByAdmin(
  propertyId: string,
  actor: UserProfile
): Promise<{ success?: boolean; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return { error: 'Only platform administrators can delete imported genuine listings.', status: 403 };
  }

  const configured = isSupabaseConfiguredForGenuineStore();
  const { records } = await listAllGenuineRecordsInternal();
  const existing = records.find((r) => r.id === propertyId);
  if (!existing) {
    return { error: 'Genuine property listing not found.', status: 404 };
  }

  if (configured) {
    const client = getGenuineSupabaseClient();
    if (!client) {
      throw new GenuinePersistenceError('Supabase admin client unavailable.', 503);
    }
    const { error } = await client.from('genuine_properties').delete().eq('id', propertyId);
    if (error) {
      return { error: `Failed to delete genuine listing from Supabase: ${error.message}`, status: 500 };
    }
    return { success: true, status: 200 };
  }

  writeLocalGenuineRecords(readLocalGenuineRecords().filter((r) => r.id !== propertyId));
  writeLocalGenuineLogs(readLocalGenuineLogs().filter((l) => l.propertyId !== propertyId));
  return { success: true, status: 200 };
}

export async function syncLocalGenuinePropertiesToSupabase(): Promise<{
  synced: boolean;
  upsertedCount: number;
  reason?: string;
}> {
  const probe = await checkGenuineTableReady();
  if (!probe.tableReady) {
    return { synced: false, upsertedCount: 0, reason: probe.reason };
  }
  const client = getGenuineSupabaseClient();
  if (!client) {
    return { synced: false, upsertedCount: 0, reason: 'Database client unavailable' };
  }
  const localRecords = readLocalGenuineRecords();
  if (localRecords.length === 0) {
    return { synced: true, upsertedCount: 0 };
  }

  const { error } = await client
    .from('genuine_properties')
    .upsert(localRecords.map(mapGenuineRecordToSupabaseRow), {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
  if (error) {
    return { synced: false, upsertedCount: 0, reason: error.message };
  }

  const localLogs = readLocalGenuineLogs();
  if (localLogs.length > 0) {
    const { error: logErr } = await client.from('genuine_verification_logs').insert(
      localLogs.map((l) => ({
        genuine_property_id: l.propertyId,
        actor_user_id: l.actorUserId,
        action_type: l.actionType,
        previous_status: l.previousStatus,
        new_status: l.newStatus,
        previous_approval: l.previousApproval,
        new_approval: l.newApproval,
        notes: l.notes,
        created_at: l.createdAt,
      }))
    );
    if (logErr) {
      return {
        synced: false,
        upsertedCount: localRecords.length,
        reason: `Properties synced, but audit logs failed: ${logErr.message}`,
      };
    }
  }

  return { synced: true, upsertedCount: localRecords.length };
}
