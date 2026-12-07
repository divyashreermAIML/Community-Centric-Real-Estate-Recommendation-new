/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_PROPERTIES } from '../data/initialProperties.ts';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../data/illustrativeDemoProperties.ts';
import { COMPARATIVE_SAMPLE_PROPERTIES } from '../data/comparativeSampleProperties.ts';
import { MARKETPLACE_EXPANSION_SAMPLE_PROPERTIES } from '../data/marketplaceDemoProperties.ts';
import type { UserProfile } from '../types/auth.ts';
import type {
  ApprovalStatus,
  DataSourceType,
  Property,
  PropertyCategory,
  PropertySourceCategory,
  PropertySourceDetails,
  VerificationStatus,
} from '../types/property.ts';
import {
  isHistoricalDatasetProperty,
  normalizePropertySourceDetails,
  sanitizeProvenanceUrl,
} from '../utils/propertySource.ts';
import {
  normalizeAmenitiesList,
  normalizePropertyCategory,
} from '../utils/amenities.ts';
import { sanitizeSafeImageUrl } from '../utils/imageUtils.ts';
import {
  checkSupabaseReady,
  getSupabaseAdmin,
  resetSupabaseSchemaCache,
} from './supabaseClient.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import { readLegacyUsersFile } from './authStore.ts';
import {
  classifyAuditLogEvent,
  sortAuditLogsNewestFirst,
  type AuditEventType,
} from '../utils/auditTrail.ts';

export interface VerificationLogEntry {
  id: string;
  propertyId: string;
  actorUserId: string | null;
  actorName: string | null;
  actorRole: string | null;
  actorEmail?: string | null;
  eventType?: AuditEventType;
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
  previousPublished: boolean | null;
  newPublished: boolean | null;
  notes: string;
  createdAt: string;
}

export interface PropertyEnquiryRecord {
  id: string;
  propertyId: string;
  senderUserId: string | null;
  ownerId: string | null;
  senderName: string;
  senderEmail: string;
  senderPhone: string;
  message: string;
  status: 'open' | 'responded' | 'closed';
  createdAt: string;
}

interface SupabasePropertyRow {
  id: string;
  owner_id: string | null;
  name: string;
  category: PropertyCategory;
  location: string;
  locality: string;
  rent: number;
  deposit: number;
  distance: number | string;
  nearest_hub: string;
  amenities: string[];
  transport: Property['transport'];
  community_score: number;
  community_breakdown: Property['communityBreakdown'];
  verification_status: VerificationStatus;
  approval_status: ApprovalStatus;
  is_published: boolean;
  is_private: boolean;
  data_source_type: DataSourceType;
  is_sample: boolean;
  latitude: number;
  longitude: number;
  primary_image_url: string;
  description: string;
  specs: Property['specs'];
  is_custom_added: boolean;
  created_at: string;
  updated_at: string;
}

const CATEGORY_FALLBACKS: Record<PropertyCategory, string> = {
  'Student PG': '/images/bengaluru_student_pg_1794064061182.jpg',
  Residential: '/images/bengaluru_residential_apt_1794064061625.jpg',
  Commercial: '/images/bengaluru_commercial_office_1794064061447.jpg',
};

const PENDING_BY_DEFAULT_SAMPLE_IDS = new Set(['PROP-BLR-004', 'PROP-BLR-009']);

function getDataFilePath(filename: string): string | null {
  const dir = resolveWritableDataDir();
  return dir ? path.join(dir, filename) : null;
}

export function normalizeServerImageUrl(
  rawUrl?: string | null,
  category: PropertyCategory = 'Residential'
): string {
  const safeUrl = sanitizeSafeImageUrl(rawUrl);
  if (!safeUrl) {
    return CATEGORY_FALLBACKS[category] || '/images/fallback_property.svg';
  }
  return safeUrl;
}

export function prepareInitialSampleProperty(sample: Property): Property {
  const isPendingSample = PENDING_BY_DEFAULT_SAMPLE_IDS.has(sample.id);
  const safeVerification: VerificationStatus = isPendingSample
    ? 'Pending Audit'
    : sample.verificationStatus === 'Verified'
      ? 'Demo Verified'
      : sample.verificationStatus;
  const updatedAt = sample.updatedAt || sample.createdAt;
  const base: Property = {
    ...sample,
    ownerId: sample.ownerId ?? null,
    imageUrl: normalizeServerImageUrl(sample.imageUrl, sample.category),
    verificationStatus: safeVerification,
    approvalStatus: isPendingSample ? 'pending' : 'approved',
    isPublished: !isPendingSample,
    isPrivate: false,
    dataSourceType: 'sample',
    isSample: true,
    isCustomAdded: false,
    updatedAt,
  };
  return {
    ...base,
    sourceDetails: normalizePropertySourceDetails(base),
  };
}

export function buildSeedSampleProperties(): Property[] {
  return INITIAL_PROPERTIES.map(prepareInitialSampleProperty);
}

export function buildExtendedDemoProperties(): Property[] {
  return ILLUSTRATIVE_DEMO_PROPERTIES.map(prepareInitialSampleProperty);
}

export function buildComparativeSampleProperties(): Property[] {
  return COMPARATIVE_SAMPLE_PROPERTIES.map(prepareInitialSampleProperty);
}

export function buildMarketplaceSampleProperties(): Property[] {
  return MARKETPLACE_EXPANSION_SAMPLE_PROPERTIES.map(prepareInitialSampleProperty);
}

export function buildCatalogSeedProperties(): Property[] {
  return [
    ...buildSeedSampleProperties(),
    ...buildExtendedDemoProperties(),
    ...buildComparativeSampleProperties(),
    ...buildMarketplaceSampleProperties(),
  ];
}

function sanitizePropertySpecsPayload(
  rawSpecsInput: unknown,
  fallbackHistorical?: Property['specs']['historicalDataset']
): Property['specs'] {
  const rawSpecs = (
    rawSpecsInput && typeof rawSpecsInput === 'object' ? rawSpecsInput : {}
  ) as Record<string, unknown>;
  const rawHistorical =
    rawSpecs.historicalDataset && typeof rawSpecs.historicalDataset === 'object'
      ? (rawSpecs.historicalDataset as Property['specs']['historicalDataset'])
      : fallbackHistorical;
  const rawVirtualTour =
    rawSpecs.virtualTour && typeof rawSpecs.virtualTour === 'object'
      ? (rawSpecs.virtualTour as Property['specs']['virtualTour'])
      : undefined;
  const sanitizedTourScenes =
    rawVirtualTour && Array.isArray(rawVirtualTour.scenes)
      ? rawVirtualTour.scenes
          .map((scene, idx) => {
            if (!scene || typeof scene !== 'object') return null;
            const safeSceneImg = sanitizeSafeImageUrl(scene.imageUrl);
            if (!safeSceneImg) return null;
            return {
              id: String(scene.id || `scene-${idx + 1}`).slice(0, 64),
              title: String(scene.title || `View ${idx + 1}`).slice(0, 120),
              ...(typeof scene.caption === 'string' && scene.caption.trim()
                ? { caption: scene.caption.trim().slice(0, 200) }
                : {}),
              imageUrl: safeSceneImg,
              isPanorama: Boolean(scene.isPanorama),
              ...(Number.isFinite(Number(scene.defaultYaw))
                ? { defaultYaw: Number(scene.defaultYaw) }
                : {}),
            };
          })
          .filter((s): s is NonNullable<typeof s> => Boolean(s))
      : [];
  const rawGallery = Array.isArray(rawSpecs.galleryImages)
    ? rawSpecs.galleryImages
        .map((u) => sanitizeSafeImageUrl(String(u || '').trim()))
        .filter((u): u is string => Boolean(u))
        .slice(0, 8)
    : undefined;

  return {
    areaSqFt: Number(rawSpecs.areaSqFt ?? 500),
    occupancyOrType: String(rawSpecs.occupancyOrType ?? 'Standard Listing').slice(0, 120),
    furnishing:
      (rawSpecs.furnishing as Property['specs']['furnishing']) || 'Semi-Furnished',
    ...(typeof rawSpecs.residentialBhk === 'string' && rawSpecs.residentialBhk.trim()
      ? { residentialBhk: rawSpecs.residentialBhk.trim().slice(0, 32) }
      : {}),
    ...(typeof rawSpecs.pgRoomSharing === 'string' && rawSpecs.pgRoomSharing.trim()
      ? { pgRoomSharing: rawSpecs.pgRoomSharing.trim().slice(0, 48) }
      : {}),
    ...(rawSpecs.transactionType === 'Buy' || rawSpecs.transactionType === 'Rent'
      ? { transactionType: rawSpecs.transactionType }
      : {}),
    ...(typeof rawSpecs.marketplaceCategory === 'string' && rawSpecs.marketplaceCategory.trim()
      ? {
          marketplaceCategory: rawSpecs.marketplaceCategory.trim().slice(0, 64) as Property['specs']['marketplaceCategory'],
        }
      : {}),
    ...(Number.isFinite(Number(rawSpecs.salePriceInr)) && Number(rawSpecs.salePriceInr) > 0
      ? { salePriceInr: Math.round(Number(rawSpecs.salePriceInr)) }
      : {}),
    ...(Number.isFinite(Number(rawSpecs.pricePerSqFt)) && Number(rawSpecs.pricePerSqFt) > 0
      ? { pricePerSqFt: Math.round(Number(rawSpecs.pricePerSqFt)) }
      : {}),
    ...(typeof rawSpecs.plotDimensions === 'string' && rawSpecs.plotDimensions.trim()
      ? { plotDimensions: rawSpecs.plotDimensions.trim().slice(0, 80) }
      : {}),
    ...(rawGallery && rawGallery.length > 0 ? { galleryImages: rawGallery } : {}),
    ...(sanitizedTourScenes.length > 0 && rawVirtualTour
      ? {
          virtualTour: {
            hasPanorama: Boolean(rawVirtualTour.hasPanorama || sanitizedTourScenes.some((s) => s.isPanorama)),
            isSampleMedia: Boolean(rawVirtualTour.isSampleMedia),
            label: String(rawVirtualTour.label || 'Listing Media').slice(0, 120),
            scenes: sanitizedTourScenes,
          },
        }
      : {}),
    ...(typeof rawSpecs.providerType === 'string' && rawSpecs.providerType.trim()
      ? { providerType: rawSpecs.providerType.trim().slice(0, 64) }
      : {}),
    ...(rawHistorical ? { historicalDataset: rawHistorical } : {}),
  };
}

function sanitizeStoredPropertyRecord(prop: Property): Property {
  const rawSpecs = (prop.specs || {}) as unknown as Record<string, unknown>;
  const rawProvenance =
    (prop.sourceDetails as Partial<PropertySourceDetails> | undefined) ||
    (rawSpecs.provenance as Partial<PropertySourceDetails> | undefined);
  const rawHistorical =
    rawSpecs.historicalDataset && typeof rawSpecs.historicalDataset === 'object'
      ? (rawSpecs.historicalDataset as Property['specs']['historicalDataset'])
      : undefined;
  const cleanSpecs = sanitizePropertySpecsPayload(rawSpecs, rawHistorical);

  const isSample =
    Boolean(prop.isSample) ||
    prop.dataSourceType === 'sample' ||
    rawProvenance?.sourceCategory === 'sample_dataset';

  const isHistorical =
    !isSample &&
    (prop.dataSourceType === 'aggregate' ||
      rawProvenance?.sourceCategory === 'historical_dataset' ||
      Boolean(rawHistorical?.isHistorical));

  const safeVerification: VerificationStatus =
    isSample && prop.verificationStatus === 'Verified'
      ? 'Demo Verified'
      : isHistorical && prop.verificationStatus === 'Verified'
        ? 'Academic Dataset'
        : prop.verificationStatus;

  const updatedAt =
    prop.updatedAt || rawProvenance?.lastUpdatedAt || prop.createdAt;

  const normalizedBase: Property = {
    ...prop,
    isSample,
    dataSourceType: isSample
      ? 'sample'
      : isHistorical
        ? 'aggregate'
        : prop.dataSourceType || 'verified',
    verificationStatus: safeVerification,
    imageUrl:
      isHistorical && (!prop.imageUrl || !prop.imageUrl.trim())
        ? ''
        : normalizeServerImageUrl(prop.imageUrl, prop.category),
    specs: cleanSpecs,
    sourceDetails: rawProvenance as PropertySourceDetails | undefined,
    updatedAt,
  };

  return {
    ...normalizedBase,
    sourceDetails: normalizePropertySourceDetails(normalizedBase),
  };
}

function mapSupabaseRowToProperty(row: SupabasePropertyRow): Property {
  const rawSpecs = (
    row.specs && typeof row.specs === 'object' ? row.specs : {}
  ) as unknown as Record<string, unknown>;
  const rawProvenance =
    rawSpecs.provenance && typeof rawSpecs.provenance === 'object'
      ? (rawSpecs.provenance as Partial<PropertySourceDetails>)
      : undefined;
  const rawHistorical =
    rawSpecs.historicalDataset && typeof rawSpecs.historicalDataset === 'object'
      ? (rawSpecs.historicalDataset as Property['specs']['historicalDataset'])
      : undefined;

  const cleanSpecs = sanitizePropertySpecsPayload(rawSpecs, rawHistorical);

  const isSample =
    Boolean(row.is_sample) ||
    row.data_source_type === 'sample' ||
    rawProvenance?.sourceCategory === 'sample_dataset';

  const isHistorical =
    !isSample &&
    (row.data_source_type === 'aggregate' ||
      rawProvenance?.sourceCategory === 'historical_dataset' ||
      Boolean(rawHistorical?.isHistorical));

  const safeVerification: VerificationStatus =
    isSample && row.verification_status === 'Verified'
      ? 'Demo Verified'
      : isHistorical && row.verification_status === 'Verified'
        ? 'Academic Dataset'
        : row.verification_status;

  const normalizedCat = normalizePropertyCategory(row.category) || row.category;

  const baseProp: Property = {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    category: normalizedCat,
    location: row.location,
    locality: row.locality,
    rent: Number(row.rent),
    deposit: Number(row.deposit),
    distance: Number(row.distance),
    nearestHub: row.nearest_hub,
    amenities: isHistorical ? [] : normalizeAmenitiesList(row.amenities),
    transport: row.transport,
    communityScore: Number(row.community_score),
    communityBreakdown: row.community_breakdown,
    verificationStatus: safeVerification,
    approvalStatus: row.approval_status,
    isPublished: Boolean(row.is_published),
    isPrivate: Boolean(row.is_private),
    dataSourceType: isSample ? 'sample' : isHistorical ? 'aggregate' : row.data_source_type,
    isSample,
    sourceDetails: rawProvenance as PropertySourceDetails | undefined,
    coordinates: [Number(row.latitude), Number(row.longitude)],
    imageUrl:
      isHistorical && (!row.primary_image_url || !row.primary_image_url.trim())
        ? ''
        : normalizeServerImageUrl(row.primary_image_url, row.category),
    description: row.description || '',
    specs: cleanSpecs,
    isCustomAdded: Boolean(row.is_custom_added),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  return {
    ...baseProp,
    sourceDetails: normalizePropertySourceDetails(baseProp),
  };
}

export function mapPropertyToSupabaseRow(prop: Property): Record<string, unknown> {
  const normalizedSourceDetails = normalizePropertySourceDetails(prop);
  const isSample =
    Boolean(prop.isSample) || normalizedSourceDetails.sourceCategory === 'sample_dataset';
  const isHistorical =
    !isSample &&
    (isHistoricalDatasetProperty(prop) ||
      normalizedSourceDetails.sourceCategory === 'historical_dataset');
  const safeVerification: VerificationStatus =
    isSample && prop.verificationStatus === 'Verified'
      ? 'Demo Verified'
      : isHistorical && prop.verificationStatus === 'Verified'
        ? 'Academic Dataset'
        : prop.verificationStatus;

  const cleanSpecsPayload = {
    ...sanitizePropertySpecsPayload(prop.specs, prop.specs?.historicalDataset),
    provenance: normalizedSourceDetails,
  };

  return {
    id: prop.id,
    owner_id: prop.ownerId ?? null,
    name: prop.name,
    category: prop.category,
    location: prop.location,
    locality: prop.locality,
    rent: Math.max(1, Math.round(Number(prop.rent))),
    deposit: Math.max(0, Math.round(Number(prop.deposit || 0))),
    distance: Number(prop.distance || 0),
    nearest_hub: prop.nearestHub,
    amenities: Array.isArray(prop.amenities) ? prop.amenities : [],
    transport: prop.transport,
    community_score: Math.min(100, Math.max(0, Math.round(Number(prop.communityScore)))),
    community_breakdown: prop.communityBreakdown,
    verification_status: safeVerification,
    approval_status: prop.approvalStatus || 'pending',
    is_published: Boolean(prop.isPublished),
    is_private: Boolean(prop.isPrivate),
    data_source_type: isSample
      ? 'sample'
      : isHistorical || prop.dataSourceType === 'aggregate'
        ? 'aggregate'
        : 'verified',
    is_sample: isSample,
    latitude: Number(prop.coordinates?.[0] ?? (isHistorical ? 0 : 12.9716)),
    longitude: Number(prop.coordinates?.[1] ?? (isHistorical ? 0 : 77.5946)),
    primary_image_url:
      isHistorical && (!prop.imageUrl || !prop.imageUrl.trim())
        ? ''
        : normalizeServerImageUrl(prop.imageUrl, prop.category),
    description: prop.description || '',
    specs: cleanSpecsPayload,
    is_custom_added: Boolean(prop.isCustomAdded),
    created_at: prop.createdAt || new Date().toISOString(),
    updated_at: prop.updatedAt || normalizedSourceDetails.lastUpdatedAt || new Date().toISOString(),
  };
}

// --- Local JSON Fallback Helpers ---

let inMemoryProps: Property[] | null = null;
let inMemoryLogs: VerificationLogEntry[] = [];
let inMemoryEnquiries: PropertyEnquiryRecord[] = [];

export function readLocalPropertiesFile(): Property[] {
  const filePath = getDataFilePath('properties.json');
  if (!filePath) {
    if (!inMemoryProps) inMemoryProps = buildCatalogSeedProperties();
    return inMemoryProps.map(sanitizeStoredPropertyRecord);
  }
  if (!fs.existsSync(filePath)) {
    const seeded = buildCatalogSeedProperties();
    writeLocalPropertiesFile(seeded);
    return seeded;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = buildCatalogSeedProperties();
      writeLocalPropertiesFile(seeded);
      return seeded;
    }
    return (parsed as Property[]).map(sanitizeStoredPropertyRecord);
  } catch {
    return buildCatalogSeedProperties();
  }
}

function writeLocalPropertiesFile(props: Property[]): void {
  const filePath = getDataFilePath('properties.json');
  if (!filePath) {
    inMemoryProps = [...props];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(props, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function readLocalLogsFile(): VerificationLogEntry[] {
  const filePath = getDataFilePath('verification_logs.json');
  if (!filePath) return inMemoryLogs;
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalLogsFile(logs: VerificationLogEntry[]): void {
  const filePath = getDataFilePath('verification_logs.json');
  if (!filePath) {
    inMemoryLogs = [...logs];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(logs, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

interface InsertVerificationLogParams {
  propertyId: string;
  actorUserId: string | null;
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
  previousPublished: boolean | null;
  newPublished: boolean | null;
  notes: string;
  createdAt: string;
}

async function insertSupabaseVerificationLog(
  client: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  params: InsertVerificationLogParams
): Promise<void> {
  const basePayload = {
    property_id: params.propertyId,
    actor_user_id: params.actorUserId,
    previous_status: params.previousStatus,
    new_status: params.newStatus,
    previous_approval: params.previousApproval,
    new_approval: params.newApproval,
    notes: params.notes,
    created_at: params.createdAt,
  };

  const { error } = await client.from('verification_logs').insert({
    ...basePayload,
    previous_published: params.previousPublished,
    new_published: params.newPublished,
  });

  if (error) {
    const msg = String(error.message || '').toLowerCase();
    // Graceful fallback if 004_verification_log_publication_fields.sql has not been executed yet
    if (msg.includes('previous_published') || msg.includes('new_published')) {
      const { error: fallbackErr } = await client.from('verification_logs').insert(basePayload);
      if (fallbackErr) {
        console.error('Supabase verification_logs fallback insert warning:', fallbackErr.message);
      }
    } else {
      console.error('Supabase verification_logs insert warning:', error.message);
    }
  }
}

function appendLocalVerificationLog(
  params: InsertVerificationLogParams,
  actor?: UserProfile | null
): void {
  const logs = readLocalLogsFile();
  logs.unshift({
    id: `LOG-${crypto.randomUUID()}`,
    propertyId: params.propertyId,
    actorUserId: params.actorUserId,
    actorName: actor?.fullName ?? null,
    actorRole: actor?.role ?? null,
    previousStatus: params.previousStatus,
    newStatus: params.newStatus,
    previousApproval: params.previousApproval,
    newApproval: params.newApproval,
    previousPublished: params.previousPublished,
    newPublished: params.newPublished,
    notes: params.notes,
    createdAt: params.createdAt,
  });
  writeLocalLogsFile(logs);
}

function readLocalEnquiriesFile(): PropertyEnquiryRecord[] {
  const filePath = getDataFilePath('enquiries.json');
  if (!filePath) return inMemoryEnquiries;
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalEnquiriesFile(enquiries: PropertyEnquiryRecord[]): void {
  const filePath = getDataFilePath('enquiries.json');
  if (!filePath) {
    inMemoryEnquiries = [...enquiries];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(enquiries, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

async function useSupabaseProperties(): Promise<boolean> {
  const status = await checkSupabaseReady();
  return status.configured && status.schemaReady;
}

export function isPropertyPubliclyVisible(prop: Property): boolean {
  return (
    prop.isPublished === true &&
    prop.approvalStatus === 'approved' &&
    prop.isPrivate !== true
  );
}

function isRecoverableSupabaseReadError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('invalid path') ||
    lower.includes('does not exist') ||
    lower.includes('pgrst') ||
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('invalid api key')
  );
}

// --- Public & Authorized Queries ---

let extendedDemoSeedPromise: Promise<void> | null = null;

/**
 * Idempotently seeds DEMO-BLR-* illustrative demo records into Supabase
 * without touching the 13 PROP-BLR-* sample rows or 879 HIST-BLR-* rows.
 */
export async function ensureExtendedDemoPropertiesSeeded(): Promise<void> {
  if (extendedDemoSeedPromise) {
    return extendedDemoSeedPromise;
  }

  extendedDemoSeedPromise = (async () => {
    try {
      if (!(await useSupabaseProperties())) return;
      const client = getSupabaseAdmin();
      if (!client) return;

      const demoCatalog = [
        ...buildExtendedDemoProperties(),
        ...buildComparativeSampleProperties(),
        ...buildMarketplaceSampleProperties(),
      ];
      const { data: existingDemoRows, error: fetchErr } = await client
        .from('properties')
        .select('id')
        .like('id', 'DEMO-%');

      if (fetchErr) {
        console.warn('Extended demo check warning:', fetchErr.message);
        extendedDemoSeedPromise = null;
        return;
      }

      const existingIds = new Set((existingDemoRows || []).map((r: any) => String(r.id)));
      const missingDemos = demoCatalog.filter((d) => !existingIds.has(d.id));
      if (missingDemos.length === 0) return;

      for (const demo of missingDemos) {
        const { error: upsertErr } = await client
          .from('properties')
          .upsert(mapPropertyToSupabaseRow(demo), {
            onConflict: 'id',
            ignoreDuplicates: true,
          });
        if (upsertErr) {
          console.warn(`Extended demo seed skipped for ${demo.id}:`, upsertErr.message);
          continue;
        }

        const { data: existingImgs } = await client
          .from('property_images')
          .select('id')
          .eq('property_id', demo.id)
          .limit(1);

        if (!existingImgs || existingImgs.length === 0) {
          await client.from('property_images').insert({
            property_id: demo.id,
            image_url: demo.imageUrl,
            caption: `${demo.name} Primary View`,
            is_primary: true,
            display_order: 0,
            uploaded_by: null,
          });
        }
      }
    } catch (err) {
      console.warn('Extended demo seeding warning:', err);
      extendedDemoSeedPromise = null;
    }
  })();

  return extendedDemoSeedPromise;
}

export async function listPublicProperties(): Promise<Property[]> {
  if (await useSupabaseProperties()) {
    await ensureExtendedDemoPropertiesSeeded();
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client
        .from('properties')
        .select('*')
        .eq('is_published', true)
        .eq('approval_status', 'approved')
        .eq('is_private', false)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Supabase listPublicProperties error:', error.message);
        if (isRecoverableSupabaseReadError(error.message)) {
          resetSupabaseSchemaCache();
          return readLocalPropertiesFile().filter(isPropertyPubliclyVisible);
        }
        throw new Error('Failed to fetch published properties.');
      }

      return (data || []).map((r) => mapSupabaseRowToProperty(r as SupabasePropertyRow));
    }
  }

  return readLocalPropertiesFile().filter(isPropertyPubliclyVisible);
}

export async function listManageableProperties(actor: UserProfile): Promise<Property[]> {
  if (actor.role !== 'admin' && actor.role !== 'owner') {
    return [];
  }

  if (await useSupabaseProperties()) {
    await ensureExtendedDemoPropertiesSeeded();
    const client = getSupabaseAdmin();
    if (client) {
      let query = client
        .from('properties')
        .select('*')
        .order('created_at', { ascending: false });

      if (actor.role === 'owner') {
        query = query.eq('owner_id', actor.id);
      }

      const { data, error } = await query;
      if (error) {
        console.error('Supabase listManageableProperties error:', error.message);
        if (isRecoverableSupabaseReadError(error.message)) {
          resetSupabaseSchemaCache();
          const allLocal = readLocalPropertiesFile();
          return actor.role === 'admin'
            ? allLocal
            : allLocal.filter((p) => p.ownerId === actor.id);
        }
        throw new Error('Failed to load manageable properties.');
      }

      return (data || []).map((r) => mapSupabaseRowToProperty(r as SupabasePropertyRow));
    }
  }

  const all = readLocalPropertiesFile();
  if (actor.role === 'admin') {
    return all;
  }
  return all.filter((p) => p.ownerId === actor.id);
}

export async function getPropertyByIdRaw(id: string): Promise<Property | null> {
  if (await useSupabaseProperties()) {
    await ensureExtendedDemoPropertiesSeeded();
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client
        .from('properties')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        console.error('Supabase getPropertyByIdRaw error:', error.message);
        return null;
      }
      return data ? mapSupabaseRowToProperty(data as SupabasePropertyRow) : null;
    }
  }

  return readLocalPropertiesFile().find((p) => p.id === id) || null;
}

export async function getPropertyByIdForActor(
  id: string,
  actor?: UserProfile | null
): Promise<Property | null> {
  const prop = await getPropertyByIdRaw(id);
  if (!prop) return null;
  if (isPropertyPubliclyVisible(prop)) return prop;
  if (actor && (actor.role === 'admin' || prop.ownerId === actor.id)) {
    return prop;
  }
  return null;
}

// --- Create / Update / Delete with Strict Server-Side Ownership & RBAC ---

export interface CreatePropertyInput {
  name: string;
  category: PropertyCategory;
  location: string;
  locality: string;
  rent: number;
  deposit?: number;
  distance?: number;
  nearestHub: string;
  amenities?: string[];
  transport: Property['transport'];
  communityScore: number;
  communityBreakdown?: Property['communityBreakdown'];
  verificationStatus?: VerificationStatus;
  approvalStatus?: ApprovalStatus;
  isPublished?: boolean;
  isPrivate?: boolean;
  isSample?: boolean;
  sourceDetails?: Partial<PropertySourceDetails>;
  coordinates?: [number, number];
  imageUrl?: string;
  description?: string;
  specs: Property['specs'];
}

export async function createPropertyForActor(
  input: CreatePropertyInput,
  actor: UserProfile
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    return { error: 'Only property owners and admins can create listings.', status: 403 };
  }

  const name = (input.name?.trim() || '').slice(0, 160);
  const location = (input.location?.trim() || '').slice(0, 240);
  const locality = (input.locality?.trim() || '').slice(0, 100);
  const nearestHub = (input.nearestHub?.trim() || '').slice(0, 140);
  const rent = Number(input.rent);

  if (name.length < 3 || !location || !locality || !nearestHub || !Number.isFinite(rent) || rent <= 0 || rent > 50_000_000) {
    return {
      error: 'Valid property name, locality, address, nearest hub, and positive monthly rent are required.',
      status: 400,
    };
  }

  const isAdmin = actor.role === 'admin';
  const requestedCategory = input.sourceDetails?.sourceCategory;
  if (
    !isAdmin &&
    (input.isSample === true ||
      requestedCategory === 'sample_dataset' ||
      requestedCategory === 'verified_source')
  ) {
    return {
      error: 'Only platform administrators can assign sample dataset or verified source provenance.',
      status: 403,
    };
  }

  const category: PropertyCategory =
    normalizePropertyCategory(input.category) || 'Residential';

  const score = Math.min(100, Math.max(0, Math.round(Number(input.communityScore || 80))));
  const now = new Date().toISOString();
  const newId = `PROP-BLR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  // Owners CANNOT self-approve or immediately publish listings
  let approvalStatus: ApprovalStatus = 'pending';
  let isPublished = false;
  let verificationStatus: VerificationStatus = 'Pending Audit';
  let isSample = false;
  let dataSourceType: DataSourceType = 'verified';
  let sourceCategory: PropertySourceCategory =
    requestedCategory === 'agent_submitted' ? 'agent_submitted' : 'owner_submitted';

  if (isAdmin) {
    const requestedStatus = input.verificationStatus;
    isSample =
      input.isSample === true ||
      requestedCategory === 'sample_dataset' ||
      requestedStatus === 'Demo Verified' ||
      requestedStatus === 'Academic Dataset';

    if (isSample) {
      if (requestedStatus === 'Verified') {
        return {
          error: 'Sample dataset listings cannot be labeled as Verified real-world properties.',
          status: 400,
        };
      }
      dataSourceType = 'sample';
      sourceCategory = 'sample_dataset';
      if (requestedStatus === 'Demo Verified' || requestedStatus === 'Academic Dataset') {
        approvalStatus = input.approvalStatus || 'approved';
        isPublished =
          input.isPublished !== undefined
            ? Boolean(input.isPublished)
            : approvalStatus === 'approved';
        verificationStatus = requestedStatus;
      } else {
        approvalStatus = input.approvalStatus || 'pending';
        isPublished = approvalStatus === 'approved' && input.isPublished !== false;
        verificationStatus = requestedStatus || 'Pending Audit';
      }
    } else {
      sourceCategory =
        requestedCategory === 'agent_submitted'
          ? 'agent_submitted'
          : requestedCategory === 'verified_source'
            ? 'verified_source'
            : requestedStatus === 'Verified' || input.approvalStatus === 'approved'
              ? 'verified_source'
              : 'owner_submitted';

      if (requestedStatus === 'Verified' || input.approvalStatus === 'approved') {
        approvalStatus = input.approvalStatus || 'approved';
        isPublished =
          input.isPublished !== undefined
            ? Boolean(input.isPublished)
            : approvalStatus === 'approved';
        verificationStatus = 'Verified';
      } else if (requestedStatus === 'Rejected' || input.approvalStatus === 'rejected') {
        approvalStatus = 'rejected';
        isPublished = false;
        verificationStatus = 'Rejected';
      }
    }
  }

  let defaultSourceName = input.sourceDetails?.sourceName?.trim() || '';
  let defaultReferenceId = input.sourceDetails?.referenceOrReraId?.trim() || undefined;
  const safeSourceUrl = sanitizeProvenanceUrl(input.sourceDetails?.sourceUrl);

  const supabaseActive = await useSupabaseProperties();
  if (supabaseActive && !isSample && (!defaultSourceName || !defaultReferenceId)) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data: ownerProfile } = await client
        .from('owner_profiles')
        .select('agency_name, rera_or_license_id')
        .eq('user_id', actor.id)
        .maybeSingle();
      if (ownerProfile) {
        if (!defaultSourceName && ownerProfile.agency_name) {
          defaultSourceName = String(ownerProfile.agency_name).trim();
        }
        if (!defaultReferenceId && ownerProfile.rera_or_license_id) {
          defaultReferenceId = String(ownerProfile.rera_or_license_id).trim();
        }
      }
    }
  }

  const rawSourceDetails: PropertySourceDetails = {
    sourceCategory,
    sourceName:
      defaultSourceName ||
      (sourceCategory === 'sample_dataset'
        ? 'CivicRealms Bengaluru Academic Sample Dataset'
        : sourceCategory === 'verified_source'
          ? 'Verified Bengaluru Property Registry'
          : actor.organizationOrCollege?.trim() ||
            (sourceCategory === 'agent_submitted'
              ? `${actor.fullName} (Agent Submission)`
              : `${actor.fullName} (Direct Owner)`)),
    submitterType:
      sourceCategory === 'sample_dataset'
        ? 'system_sample'
        : sourceCategory === 'agent_submitted'
          ? 'agent'
          : sourceCategory === 'verified_source'
            ? 'verified_partner'
            : 'owner',
    ...(defaultReferenceId ? { referenceOrReraId: defaultReferenceId } : {}),
    ...(safeSourceUrl ? { sourceUrl: safeSourceUrl } : {}),
    ...(input.sourceDetails?.verificationNotes?.trim()
      ? { verificationNotes: input.sourceDetails.verificationNotes.trim() }
      : {}),
    ...(!isSample && verificationStatus === 'Verified' && approvalStatus === 'approved'
      ? { lastVerifiedAt: now }
      : {}),
    lastUpdatedAt: now,
  };

  const newPropertyDraft: Property = {
    id: newId,
    ownerId: actor.id,
    name,
    category,
    location,
    locality,
    rent: Math.round(rent),
    deposit: Math.max(0, Math.round(Number(input.deposit ?? rent * 2))),
    distance: Number(input.distance ?? 1.5),
    nearestHub,
    amenities: normalizeAmenitiesList(input.amenities),
    transport: input.transport || {
      metroConnectivity: false,
      nearestMetroStation: 'Nearest Corridor Station',
      distanceToMetroKm: 2.0,
      busStopProximity: '200m from Main Road',
      cabsAvailability: 'Good',
    },
    communityScore: score,
    communityBreakdown: input.communityBreakdown || {
      safetyAndLighting: Math.min(100, Math.round(score * 1.02)),
      walkabilityAndTransit: Math.min(100, Math.round(score * 0.98)),
      socialAndDining: Math.min(100, Math.round(score * 1.01)),
      civicInfrastructure: Math.min(100, Math.round(score * 0.96)),
      noiseAndCleanliness: Math.min(100, Math.round(score * 0.99)),
    },
    verificationStatus,
    approvalStatus,
    isPublished,
    isPrivate: Boolean(input.isPrivate),
    dataSourceType,
    isSample,
    sourceDetails: rawSourceDetails,
    coordinates:
      Array.isArray(input.coordinates) &&
      input.coordinates.length === 2 &&
      Number.isFinite(Number(input.coordinates[0])) &&
      Number.isFinite(Number(input.coordinates[1]))
        ? [Number(input.coordinates[0]), Number(input.coordinates[1])]
        : [12.9716, 77.5946],
    imageUrl: normalizeServerImageUrl(input.imageUrl, category),
    description: (input.description?.trim() || '').slice(0, 2000),
    specs: sanitizePropertySpecsPayload(
      input.specs || {
        areaSqFt: 500,
        occupancyOrType: 'Standard Listing',
        furnishing: 'Semi-Furnished',
      }
    ),
    isCustomAdded: !isSample,
    createdAt: now,
    updatedAt: now,
  };

  const newProperty: Property = {
    ...newPropertyDraft,
    sourceDetails: normalizePropertySourceDetails(newPropertyDraft),
  };

  if (supabaseActive) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('properties')
      .insert(mapPropertyToSupabaseRow(newProperty))
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase createProperty error:', error?.message);
      return { error: 'Failed to save property in database.', status: 500 };
    }

    await client.from('property_images').insert({
      property_id: newId,
      image_url: newProperty.imageUrl,
      caption: 'Primary Property Image',
      is_primary: true,
      display_order: 0,
      uploaded_by: actor.id,
    });

    await insertSupabaseVerificationLog(client, {
      propertyId: newId,
      actorUserId: actor.id,
      previousStatus: null,
      newStatus: newProperty.verificationStatus,
      previousApproval: null,
      newApproval: newProperty.approvalStatus || 'pending',
      previousPublished: null,
      newPublished: Boolean(newProperty.isPublished),
      notes: isAdmin
        ? `Listing created by Admin (${newProperty.sourceDetails?.sourceCategory || 'owner_submitted'})`
        : `Submitted (${newProperty.sourceDetails?.sourceCategory || 'owner_submitted'}) by Owner for Admin review`,
      createdAt: now,
    });

    return { property: mapSupabaseRowToProperty(data as SupabasePropertyRow), status: 201 };
  }

  const current = readLocalPropertiesFile();
  writeLocalPropertiesFile([newProperty, ...current]);
  appendLocalVerificationLog(
    {
      propertyId: newId,
      actorUserId: actor.id,
      previousStatus: null,
      newStatus: newProperty.verificationStatus,
      previousApproval: null,
      newApproval: newProperty.approvalStatus || 'pending',
      previousPublished: null,
      newPublished: Boolean(newProperty.isPublished),
      notes: isAdmin
        ? `Listing created by Admin (${newProperty.sourceDetails?.sourceCategory})`
        : `Submitted (${newProperty.sourceDetails?.sourceCategory || 'owner_submitted'}) by Owner for Admin review`,
      createdAt: now,
    },
    actor
  );

  return { property: newProperty, status: 201 };
}

export async function updatePropertyForActor(
  propertyId: string,
  updates: Partial<Property>,
  actor: UserProfile
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    return { error: 'Only property owners and admins can update listings.', status: 403 };
  }

  const existing = await getPropertyByIdRaw(propertyId);
  if (!existing) {
    return { error: 'Property listing not found.', status: 404 };
  }

  // Ownership check (Admins can edit any; Owners can ONLY edit their own)
  if (actor.role !== 'admin' && existing.ownerId !== actor.id) {
    return { error: 'Access denied. You can only modify properties you own.', status: 403 };
  }

  // Prevent owners from escalating approval/publication status, ownership, or verified/sample source
  if (actor.role !== 'admin') {
    const raw = updates as Record<string, unknown>;
    if (
      'approvalStatus' in raw ||
      'approval_status' in raw ||
      'isPublished' in raw ||
      'is_published' in raw ||
      'ownerId' in raw ||
      'owner_id' in raw ||
      'isSample' in raw ||
      'dataSourceType' in raw ||
      updates.sourceDetails?.sourceCategory === 'verified_source' ||
      updates.sourceDetails?.sourceCategory === 'sample_dataset'
    ) {
      return {
        error: 'Only platform administrators can change approval, publication, verified source, or ownership status.',
        status: 403,
      };
    }

    if (
      updates.verificationStatus &&
      updates.verificationStatus !== existing.verificationStatus &&
      updates.verificationStatus !== 'Pending Audit'
    ) {
      return {
        error: 'Only platform administrators can verify property listings.',
        status: 403,
      };
    }
  }

  if (isHistoricalDatasetProperty(existing)) {
    if (
      updates.approvalStatus === 'approved' ||
      updates.isPublished === true ||
      updates.verificationStatus === 'Verified'
    ) {
      return {
        error:
          'Historical dataset listings are archival records and cannot be approved or published.',
        status: 400,
      };
    }
  }

  if (existing.isSample) {
    if (updates.verificationStatus === 'Verified') {
      return {
        error: 'Sample dataset listings cannot be labeled as Verified real-world properties.',
        status: 400,
      };
    }
    if (
      updates.sourceDetails?.sourceCategory &&
      updates.sourceDetails.sourceCategory !== 'sample_dataset'
    ) {
      return {
        error: 'Sample dataset listings must retain sample_dataset provenance.',
        status: 400,
      };
    }
  }

  const now = new Date().toISOString();
  const nextCategory =
    (updates.category ? normalizePropertyCategory(updates.category) : null) ||
    existing.category;
  const nextScore =
    updates.communityScore !== undefined
      ? Math.min(100, Math.max(0, Math.round(Number(updates.communityScore))))
      : existing.communityScore;

  // If an owner edits a previously rejected/changes_requested listing, return it to pending review
  let nextApproval = existing.approvalStatus || 'pending';
  let nextPublished = Boolean(existing.isPublished);
  let nextVerification = existing.verificationStatus;

  if (actor.role === 'admin') {
    if (updates.approvalStatus) nextApproval = updates.approvalStatus;
    if (typeof updates.isPublished === 'boolean') nextPublished = updates.isPublished;
    if (updates.verificationStatus) nextVerification = updates.verificationStatus;

    if (nextApproval === 'rejected') {
      if (updates.isPublished === true) {
        return { error: 'Rejected listings cannot be published.', status: 400 };
      }
      nextPublished = false;
      nextVerification = 'Rejected';
    } else if (nextApproval !== 'approved') {
      if (updates.isPublished === true) {
        return { error: 'Only approved listings can be published.', status: 400 };
      }
      nextPublished = false;
    }
  } else if (!actor.isVerified || nextApproval === 'rejected' || nextApproval === 'changes_requested') {
    nextApproval = 'pending';
    nextPublished = false;
    nextVerification = 'Pending Audit';
  }

  const existingDetails = normalizePropertySourceDetails(existing);
  const incomingSource = updates.sourceDetails;
  const nextSourceCategory: PropertySourceCategory = existing.isSample
    ? 'sample_dataset'
    : incomingSource?.sourceCategory === 'agent_submitted'
      ? 'agent_submitted'
      : incomingSource?.sourceCategory === 'owner_submitted'
        ? 'owner_submitted'
        : actor.role === 'admin' && incomingSource?.sourceCategory === 'verified_source'
          ? 'verified_source'
          : existingDetails.sourceCategory;

  const mergedSourceDetails: PropertySourceDetails = {
    ...existingDetails,
    ...(incomingSource || {}),
    sourceCategory: nextSourceCategory,
    sourceName:
      incomingSource?.sourceName !== undefined
        ? incomingSource.sourceName.trim() || existingDetails.sourceName
        : existingDetails.sourceName,
    sourceUrl:
      incomingSource?.sourceUrl !== undefined
        ? sanitizeProvenanceUrl(incomingSource.sourceUrl)
        : existingDetails.sourceUrl,
    referenceOrReraId:
      incomingSource?.referenceOrReraId !== undefined
        ? incomingSource.referenceOrReraId.trim() || undefined
        : existingDetails.referenceOrReraId,
    verificationNotes:
      actor.role === 'admin' && incomingSource?.verificationNotes !== undefined
        ? incomingSource.verificationNotes.trim() || undefined
        : existingDetails.verificationNotes,
    lastUpdatedAt: now,
  };

  if (!existing.isSample && nextVerification === 'Verified' && nextApproval === 'approved') {
    mergedSourceDetails.lastVerifiedAt =
      mergedSourceDetails.lastVerifiedAt || now;
  } else if (nextVerification !== 'Verified' || nextApproval !== 'approved') {
    delete mergedSourceDetails.lastVerifiedAt;
  }

  const mergedDraft: Property = {
    ...existing,
    name: (updates.name?.trim() || existing.name).slice(0, 160),
    category: nextCategory,
    location: (updates.location?.trim() || existing.location).slice(0, 240),
    locality: (updates.locality?.trim() || existing.locality).slice(0, 100),
    rent:
      updates.rent !== undefined && Number.isFinite(Number(updates.rent))
        ? Math.min(50_000_000, Math.max(1, Math.round(Number(updates.rent))))
        : existing.rent,
    deposit:
      updates.deposit !== undefined && Number.isFinite(Number(updates.deposit))
        ? Math.min(500_000_000, Math.max(0, Math.round(Number(updates.deposit))))
        : existing.deposit,
    distance:
      updates.distance !== undefined && Number.isFinite(Number(updates.distance))
        ? Math.max(0, Number(updates.distance))
        : existing.distance,
    nearestHub: (updates.nearestHub?.trim() || existing.nearestHub).slice(0, 140),
    amenities: Array.isArray(updates.amenities)
      ? normalizeAmenitiesList(updates.amenities)
      : existing.amenities,
    transport: updates.transport ? { ...existing.transport, ...updates.transport } : existing.transport,
    communityScore: nextScore,
    communityBreakdown: updates.communityBreakdown || existing.communityBreakdown,
    verificationStatus: nextVerification,
    approvalStatus: nextApproval,
    isPublished: nextPublished,
    isPrivate: typeof updates.isPrivate === 'boolean' ? updates.isPrivate : existing.isPrivate,
    sourceDetails: mergedSourceDetails,
    coordinates:
      Array.isArray(updates.coordinates) &&
      updates.coordinates.length === 2 &&
      Number.isFinite(Number(updates.coordinates[0])) &&
      Number.isFinite(Number(updates.coordinates[1]))
        ? [Number(updates.coordinates[0]), Number(updates.coordinates[1])]
        : existing.coordinates,
    imageUrl: updates.imageUrl
      ? normalizeServerImageUrl(updates.imageUrl, nextCategory)
      : existing.imageUrl,
    description:
      updates.description !== undefined
        ? updates.description.trim().slice(0, 2000)
        : existing.description,
    specs: updates.specs
      ? sanitizePropertySpecsPayload(
          { ...existing.specs, ...updates.specs },
          existing.specs.historicalDataset
        )
      : existing.specs,
    updatedAt: now,
  };

  const merged: Property = {
    ...mergedDraft,
    sourceDetails: normalizePropertySourceDetails(mergedDraft),
  };

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const row = mapPropertyToSupabaseRow(merged);
    delete row.id;
    delete row.created_at;

    const { data, error } = await client
      .from('properties')
      .update(row)
      .eq('id', propertyId)
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase updateProperty error:', error?.message);
      return { error: 'Failed to update property.', status: 500 };
    }

    if (updates.imageUrl) {
      await client
        .from('property_images')
        .update({ image_url: merged.imageUrl })
        .eq('property_id', propertyId)
        .eq('is_primary', true);
    }

    const statusChanged =
      existing.approvalStatus !== nextApproval ||
      Boolean(existing.isPublished) !== Boolean(nextPublished) ||
      existing.verificationStatus !== nextVerification;

    if (statusChanged) {
      const editAuditNote =
        actor.role !== 'admin' && nextApproval === 'pending'
          ? 'Listing edited by Provider; returned to Pending Audit for Admin review'
          : `Moderation/publication status updated during ${actor.role === 'admin' ? 'Admin' : 'Provider'} edit`;

      await insertSupabaseVerificationLog(client, {
        propertyId,
        actorUserId: actor.id,
        previousStatus: existing.verificationStatus,
        newStatus: nextVerification,
        previousApproval: existing.approvalStatus || 'pending',
        newApproval: nextApproval,
        previousPublished: Boolean(existing.isPublished),
        newPublished: Boolean(nextPublished),
        notes: editAuditNote,
        createdAt: now,
      });
    }

    return { property: mapSupabaseRowToProperty(data as SupabasePropertyRow), status: 200 };
  }

  const all = readLocalPropertiesFile();
  const next = all.map((p) => (p.id === propertyId ? merged : p));
  writeLocalPropertiesFile(next);

  if (
    existing.approvalStatus !== nextApproval ||
    Boolean(existing.isPublished) !== Boolean(nextPublished) ||
    existing.verificationStatus !== nextVerification
  ) {
    const editAuditNote =
      actor.role !== 'admin' && nextApproval === 'pending'
        ? 'Listing edited by Provider; returned to Pending Audit for Admin review'
        : `Moderation/publication status updated during ${actor.role === 'admin' ? 'Admin' : 'Provider'} edit`;
    appendLocalVerificationLog(
      {
        propertyId,
        actorUserId: actor.id,
        previousStatus: existing.verificationStatus,
        newStatus: nextVerification,
        previousApproval: existing.approvalStatus || 'pending',
        newApproval: nextApproval,
        previousPublished: Boolean(existing.isPublished),
        newPublished: Boolean(nextPublished),
        notes: editAuditNote,
        createdAt: now,
      },
      actor
    );
  }

  return { property: merged, status: 200 };
}

export async function deletePropertyForActor(
  propertyId: string,
  actor: UserProfile
): Promise<{ success?: boolean; error?: string; status?: number }> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    return { error: 'Only property owners and admins can delete listings.', status: 403 };
  }

  const existing = await getPropertyByIdRaw(propertyId);
  if (!existing) {
    return { error: 'Property listing not found.', status: 404 };
  }

  if (actor.role !== 'admin' && existing.ownerId !== actor.id) {
    return { error: 'Access denied. You can only delete properties you own.', status: 403 };
  }

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { error } = await client.from('properties').delete().eq('id', propertyId);
    if (error) {
      console.error('Supabase deleteProperty error:', error.message);
      return { error: 'Failed to delete property.', status: 500 };
    }
    return { success: true, status: 200 };
  }

  const all = readLocalPropertiesFile();
  writeLocalPropertiesFile(all.filter((p) => p.id !== propertyId));
  writeLocalLogsFile(readLocalLogsFile().filter((l) => l.propertyId !== propertyId));
  writeLocalEnquiriesFile(readLocalEnquiriesFile().filter((e) => e.propertyId !== propertyId));
  return { success: true, status: 200 };
}

// --- Admin Moderation & Verification Audit Trail ---

export type AdminVerificationDecision =
  | 'approve'
  | 'reject'
  | 'changes_requested'
  | 'pending'
  | 'publish'
  | 'unpublish';

export async function verifyPropertyByAdmin(
  propertyId: string,
  decision: AdminVerificationDecision,
  actor: UserProfile,
  notes = '',
  explicitVerificationStatus?: VerificationStatus,
  publishOnApprove = true
): Promise<{ property?: Property; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return {
      error: 'Only administrators can verify, reject, or change publication status of listings.',
      status: 403,
    };
  }

  const existing = await getPropertyByIdRaw(propertyId);
  if (!existing) {
    return { error: 'Property listing not found.', status: 404 };
  }

  const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
  let nextApproval: ApprovalStatus = 'pending';
  let nextPublished = false;
  let nextVerification: VerificationStatus = 'Pending Audit';
  const isHistorical = isHistoricalDatasetProperty(existing);

  if (decision === 'approve') {
    if (existing.isSample && explicitVerificationStatus === 'Verified') {
      return {
        error: 'Sample dataset listings cannot be labeled as Verified real-world properties.',
        status: 400,
      };
    }
    if (isHistorical) {
      return {
        error:
          'Historical dataset listings are archival records and cannot be approved or published as available properties.',
        status: 400,
      };
    }
    nextApproval = 'approved';
    nextPublished = existing.isPrivate ? false : Boolean(publishOnApprove);
    if (existing.isSample) {
      nextVerification =
        explicitVerificationStatus === 'Academic Dataset' ||
        explicitVerificationStatus === 'Demo Verified'
          ? explicitVerificationStatus
          : existing.verificationStatus === 'Academic Dataset'
            ? 'Academic Dataset'
            : 'Demo Verified';
    } else {
      nextVerification =
        explicitVerificationStatus &&
        explicitVerificationStatus !== 'Demo Verified' &&
        explicitVerificationStatus !== 'Academic Dataset' &&
        explicitVerificationStatus !== 'Rejected' &&
        explicitVerificationStatus !== 'Pending Audit'
          ? explicitVerificationStatus
          : 'Verified';
    }
  } else if (decision === 'reject') {
    if (trimmedNotes.length < 5) {
      return {
        error: 'A clear rejection reason (at least 5 characters) is required when rejecting a listing.',
        status: 400,
      };
    }
    nextApproval = 'rejected';
    nextPublished = false;
    nextVerification = 'Rejected';
  } else if (decision === 'changes_requested') {
    if (isHistorical) {
      return {
        error: 'Historical dataset listings are read-only archive records.',
        status: 400,
      };
    }
    nextApproval = 'changes_requested';
    nextPublished = false;
    nextVerification = 'Pending Audit';
  } else if (decision === 'pending') {
    nextApproval = 'pending';
    nextPublished = false;
    nextVerification = isHistorical ? 'Academic Dataset' : 'Pending Audit';
  } else if (decision === 'publish') {
    if (isHistorical) {
      return {
        error: 'Historical dataset listings cannot be published as available properties.',
        status: 400,
      };
    }
    if (existing.approvalStatus !== 'approved') {
      return {
        error: 'Only approved listings can be published. Approve the listing first.',
        status: 400,
      };
    }
    if (existing.isPrivate) {
      return {
        error: 'Private listings cannot be published to public search.',
        status: 400,
      };
    }
    nextApproval = 'approved';
    nextPublished = true;
    nextVerification =
      existing.verificationStatus === 'Rejected' || existing.verificationStatus === 'Pending Audit'
        ? existing.isSample
          ? 'Demo Verified'
          : 'Verified'
        : existing.verificationStatus;
  } else if (decision === 'unpublish') {
    if (isHistorical) {
      return {
        error: 'Historical dataset listings are already archival and unpublished.',
        status: 400,
      };
    }
    nextApproval = existing.approvalStatus || 'pending';
    nextPublished = false;
    nextVerification = existing.verificationStatus;
  } else {
    return { error: 'Invalid verification decision.', status: 400 };
  }

  const now = new Date().toISOString();
  const existingSourceDetails = normalizePropertySourceDetails(existing);
  const nextNotes =
    decision === 'reject'
      ? trimmedNotes
      : decision === 'approve'
        ? trimmedNotes || 'Approved by platform administrator'
        : trimmedNotes || existingSourceDetails.verificationNotes;

  const nextSourceDetails: PropertySourceDetails = {
    ...existingSourceDetails,
    ...(nextNotes ? { verificationNotes: nextNotes } : {}),
    lastUpdatedAt: now,
  };
  if (!existing.isSample && !isHistorical && nextApproval === 'approved' && nextVerification === 'Verified') {
    nextSourceDetails.lastVerifiedAt =
      decision === 'approve' ? now : existingSourceDetails.lastVerifiedAt || now;
  } else {
    delete nextSourceDetails.lastVerifiedAt;
  }

  const nextSpecsWithProvenance = {
    ...sanitizePropertySpecsPayload(existing.specs, existing.specs.historicalDataset),
    provenance: nextSourceDetails,
  };

  const auditNoteText =
    trimmedNotes ||
    (decision === 'publish'
      ? 'Listing published to public search by Administrator'
      : decision === 'unpublish'
        ? 'Listing unpublished from public search by Administrator'
        : `Admin decision: ${decision}`);

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('properties')
      .update({
        approval_status: nextApproval,
        is_published: nextPublished,
        verification_status: nextVerification,
        specs: nextSpecsWithProvenance,
        updated_at: now,
      })
      .eq('id', propertyId)
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase verifyProperty error:', error?.message);
      return { error: 'Failed to record verification decision.', status: 500 };
    }

    await insertSupabaseVerificationLog(client, {
      propertyId,
      actorUserId: actor.id,
      previousStatus: existing.verificationStatus,
      newStatus: nextVerification,
      previousApproval: existing.approvalStatus || 'pending',
      newApproval: nextApproval,
      previousPublished: Boolean(existing.isPublished),
      newPublished: Boolean(nextPublished),
      notes: auditNoteText,
      createdAt: now,
    });

    return { property: mapSupabaseRowToProperty(data as SupabasePropertyRow), status: 200 };
  }

  const updated: Property = {
    ...existing,
    approvalStatus: nextApproval,
    isPublished: nextPublished,
    verificationStatus: nextVerification,
    sourceDetails: nextSourceDetails,
    updatedAt: now,
  };

  const all = readLocalPropertiesFile();
  writeLocalPropertiesFile(all.map((p) => (p.id === propertyId ? updated : p)));

  appendLocalVerificationLog(
    {
      propertyId,
      actorUserId: actor.id,
      previousStatus: existing.verificationStatus,
      newStatus: nextVerification,
      previousApproval: existing.approvalStatus || 'pending',
      newApproval: nextApproval,
      previousPublished: Boolean(existing.isPublished),
      newPublished: Boolean(nextPublished),
      notes: auditNoteText,
      createdAt: now,
    },
    actor
  );

  return { property: updated, status: 200 };
}

export async function listVerificationLogsForProperty(
  propertyId: string,
  actor: UserProfile
): Promise<{ logs?: VerificationLogEntry[]; error?: string; status?: number }> {
  const existing = await getPropertyByIdRaw(propertyId);
  if (!existing) {
    return { error: 'Property listing not found.', status: 404 };
  }

  if (actor.role !== 'admin' && existing.ownerId !== actor.id) {
    return { error: 'Access denied.', status: 403 };
  }

  const includeActorEmail = actor.role === 'admin';

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('verification_logs')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });

    if (error) {
      return { error: 'Failed to load verification audit logs.', status: 500 };
    }

    const rows = (data || []) as Array<Record<string, any>>;
    const actorIds = Array.from(
      new Set(
        rows
          .map((r) => (typeof r.actor_user_id === 'string' ? r.actor_user_id : null))
          .filter((id): id is string => Boolean(id))
      )
    );

    const actorMap = new Map<string, { fullName: string; role: string; email?: string }>();
    if (actorIds.length > 0) {
      const { data: userRows, error: userErr } = await client
        .from('users')
        .select('id, full_name, role, email')
        .in('id', actorIds);

      if (userErr) {
        console.warn('Supabase verification_logs actor lookup warning:', userErr.message);
      } else {
        for (const u of (userRows || []) as Array<Record<string, any>>) {
          if (typeof u.id === 'string') {
            actorMap.set(u.id, {
              fullName: String(u.full_name || ''),
              role: String(u.role || ''),
              ...(includeActorEmail && typeof u.email === 'string' ? { email: u.email } : {}),
            });
          }
        }
      }
    }

    const mapped: VerificationLogEntry[] = rows.map((row) => {
      const actorId = typeof row.actor_user_id === 'string' ? row.actor_user_id : null;
      const actorInfo = actorId ? actorMap.get(actorId) : undefined;
      const previousPublished =
        typeof row.previous_published === 'boolean' ? row.previous_published : null;
      const newPublished = typeof row.new_published === 'boolean' ? row.new_published : null;
      const previousStatus = row.previous_status ? String(row.previous_status) : null;
      const newStatus = String(row.new_status || '');
      const previousApproval = row.previous_approval ? String(row.previous_approval) : null;
      const newApproval = String(row.new_approval || '');
      const notes = String(row.notes || '');

      return {
        id: String(row.id),
        propertyId: String(row.property_id),
        actorUserId: actorId,
        actorName: actorInfo?.fullName || null,
        actorRole: actorInfo?.role || null,
        ...(includeActorEmail && actorInfo?.email ? { actorEmail: actorInfo.email } : {}),
        eventType: classifyAuditLogEvent({
          previousStatus,
          newStatus,
          previousApproval,
          newApproval,
          previousPublished,
          newPublished,
          notes,
        }),
        previousStatus,
        newStatus,
        previousApproval,
        newApproval,
        previousPublished,
        newPublished,
        notes,
        createdAt: String(row.created_at),
      };
    });

    return {
      logs: sortAuditLogsNewestFirst(mapped),
      status: 200,
    };
  }

  const localUsers = readLegacyUsersFile();
  const localUserMap = new Map(localUsers.map((u) => [u.id, u]));

  const localLogs = readLocalLogsFile()
    .filter((l) => l.propertyId === propertyId)
    .map((l): VerificationLogEntry => {
      const actorId = l.actorUserId ?? null;
      const resolvedUser = actorId ? localUserMap.get(actorId) : undefined;
      const previousPublished =
        typeof l.previousPublished === 'boolean' ? l.previousPublished : null;
      const newPublished = typeof l.newPublished === 'boolean' ? l.newPublished : null;
      const previousStatus = l.previousStatus ?? null;
      const newStatus = l.newStatus;
      const previousApproval = l.previousApproval ?? null;
      const newApproval = l.newApproval;
      const notes = l.notes || '';

      return {
        id: l.id,
        propertyId: l.propertyId,
        actorUserId: actorId,
        actorName: resolvedUser?.fullName ?? l.actorName ?? null,
        actorRole: resolvedUser?.role ?? l.actorRole ?? null,
        ...(includeActorEmail && resolvedUser?.email ? { actorEmail: resolvedUser.email } : {}),
        eventType: classifyAuditLogEvent({
          previousStatus,
          newStatus,
          previousApproval,
          newApproval,
          previousPublished,
          newPublished,
          notes,
        }),
        previousStatus,
        newStatus,
        previousApproval,
        newApproval,
        previousPublished,
        newPublished,
        notes,
        createdAt: l.createdAt,
      };
    });

  return {
    logs: sortAuditLogsNewestFirst(localLogs),
    status: 200,
  };
}

/**
 * Non-destructive restore: re-seeds missing sample properties without wiping user/owner listings.
 */
export async function resetDemoSampleProperties(actor: UserProfile): Promise<{
  properties?: Property[];
  error?: string;
  status?: number;
}> {
  if (actor.role !== 'admin') {
    return { error: 'Only administrators can restore sample dataset defaults.', status: 403 };
  }

  const seedSamples = buildCatalogSeedProperties();

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    for (const sample of seedSamples) {
      await client
        .from('properties')
        .upsert(mapPropertyToSupabaseRow(sample), { onConflict: 'id', ignoreDuplicates: true });

      const { data: existingImgs } = await client
        .from('property_images')
        .select('id')
        .eq('property_id', sample.id)
        .limit(1);

      if (!existingImgs || existingImgs.length === 0) {
        await client.from('property_images').insert({
          property_id: sample.id,
          image_url: sample.imageUrl,
          caption: 'Primary Property Image',
          is_primary: true,
          display_order: 0,
        });
      }
    }

    const all = await listManageableProperties(actor);
    return { properties: all, status: 200 };
  }

  const existing = readLocalPropertiesFile();
  const existingIds = new Set(existing.map((p) => p.id));
  const missing = seedSamples.filter((s) => !existingIds.has(s.id));
  const next = [...existing, ...missing];
  writeLocalPropertiesFile(next);
  return { properties: next, status: 200 };
}

// --- Property Enquiries ---

export async function createPropertyEnquiry(
  propertyId: string,
  payload: {
    senderName: string;
    senderEmail: string;
    senderPhone?: string;
    message: string;
  },
  actor?: UserProfile | null
): Promise<{ enquiry?: PropertyEnquiryRecord; error?: string; status?: number }> {
  const prop = await getPropertyByIdRaw(propertyId);
  if (!prop || !isPropertyPubliclyVisible(prop)) {
    return { error: 'Published property listing not found.', status: 404 };
  }

  const senderName = (payload.senderName || actor?.fullName || '').trim();
  const senderEmail = (payload.senderEmail || actor?.email || '').trim().toLowerCase();
  const message = (payload.message || '').trim();

  if (senderName.length < 2 || !senderEmail.includes('@') || message.length < 5) {
    return { error: 'Name, valid email, and enquiry message are required.', status: 400 };
  }

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('property_enquiries')
      .insert({
        property_id: propertyId,
        sender_user_id: actor?.id || null,
        owner_id: prop.ownerId || null,
        sender_name: senderName,
        sender_email: senderEmail,
        sender_phone: payload.senderPhone?.trim() || '',
        message,
        status: 'open',
      })
      .select('*')
      .single();

    if (error || !data) {
      return { error: 'Failed to submit enquiry.', status: 500 };
    }

    return {
      enquiry: {
        id: data.id,
        propertyId: data.property_id,
        senderUserId: data.sender_user_id,
        ownerId: data.owner_id,
        senderName: data.sender_name,
        senderEmail: data.sender_email,
        senderPhone: data.sender_phone || '',
        message: data.message,
        status: data.status,
        createdAt: data.created_at,
      },
      status: 201,
    };
  }

  const record: PropertyEnquiryRecord = {
    id: `ENQ-${crypto.randomUUID()}`,
    propertyId,
    senderUserId: actor?.id || null,
    ownerId: prop.ownerId || null,
    senderName,
    senderEmail,
    senderPhone: payload.senderPhone?.trim() || '',
    message,
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  const all = readLocalEnquiriesFile();
  writeLocalEnquiriesFile([record, ...all]);
  return { enquiry: record, status: 201 };
}

export async function listManageableEnquiries(actor: UserProfile): Promise<{
  enquiries?: Array<PropertyEnquiryRecord & { propertyName?: string; propertyLocality?: string }>;
  error?: string;
  status?: number;
}> {
  if (actor.role !== 'admin' && actor.role !== 'owner') {
    return { error: 'Only property owners and admins can view enquiries.', status: 403 };
  }

  const accessibleProps = await listManageableProperties(actor);
  const propMap = new Map(accessibleProps.map((p) => [p.id, p]));

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    let query = client
      .from('property_enquiries')
      .select('*')
      .order('created_at', { ascending: false });

    if (actor.role === 'owner') {
      const ownedIds = Array.from(propMap.keys());
      if (ownedIds.length === 0) {
        return { enquiries: [], status: 200 };
      }
      query = query.in('property_id', ownedIds);
    }

    const { data, error } = await query;
    if (error) {
      return { error: 'Failed to load property enquiries.', status: 500 };
    }

    return {
      enquiries: (data || []).map((row: any) => {
        const prop = propMap.get(row.property_id);
        return {
          id: row.id,
          propertyId: row.property_id,
          propertyName: prop?.name || row.property_id,
          propertyLocality: prop?.locality || '',
          senderUserId: row.sender_user_id,
          ownerId: row.owner_id,
          senderName: row.sender_name,
          senderEmail: row.sender_email,
          senderPhone: row.sender_phone || '',
          message: row.message,
          status: row.status,
          createdAt: row.created_at,
        };
      }),
      status: 200,
    };
  }

  const allLocal = readLocalEnquiriesFile();
  const filtered =
    actor.role === 'admin'
      ? allLocal
      : allLocal.filter((e) => e.ownerId === actor.id || propMap.has(e.propertyId));

  return {
    enquiries: filtered.map((e) => {
      const prop = propMap.get(e.propertyId);
      return {
        ...e,
        propertyName: prop?.name || e.propertyId,
        propertyLocality: prop?.locality || '',
      };
    }),
    status: 200,
  };
}

export async function listEnquiriesForSender(actor: UserProfile): Promise<{
  enquiries?: Array<
    PropertyEnquiryRecord & {
      propertyName?: string;
      propertyLocality?: string;
      propertyCategory?: string;
    }
  >;
  error?: string;
  status?: number;
}> {
  const publicProps = await listPublicProperties();
  const propMap = new Map(publicProps.map((p) => [p.id, p]));

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('property_enquiries')
      .select('*')
      .eq('sender_user_id', actor.id)
      .order('created_at', { ascending: false });

    if (error) {
      return { error: 'Failed to load your submitted enquiries.', status: 500 };
    }

    return {
      enquiries: (data || []).map((row: any) => {
        const prop = propMap.get(row.property_id);
        return {
          id: row.id,
          propertyId: row.property_id,
          propertyName: prop?.name || row.property_id,
          propertyLocality: prop?.locality || '',
          propertyCategory: prop?.category || '',
          senderUserId: row.sender_user_id,
          ownerId: row.owner_id,
          senderName: row.sender_name,
          senderEmail: row.sender_email,
          senderPhone: row.sender_phone || '',
          message: row.message,
          status: row.status,
          createdAt: row.created_at,
        };
      }),
      status: 200,
    };
  }

  const allLocal = readLocalEnquiriesFile();
  const mine = allLocal.filter((e) => e.senderUserId === actor.id);
  return {
    enquiries: mine.map((e) => {
      const prop = propMap.get(e.propertyId);
      return {
        ...e,
        propertyName: prop?.name || e.propertyId,
        propertyLocality: prop?.locality || '',
        propertyCategory: prop?.category || '',
      };
    }),
    status: 200,
  };
}

export async function updateEnquiryStatusForActor(
  enquiryId: string,
  nextStatus: 'open' | 'responded' | 'closed',
  actor: UserProfile
): Promise<{ enquiry?: PropertyEnquiryRecord; error?: string; status?: number }> {
  if (actor.role !== 'admin' && actor.role !== 'owner') {
    return { error: 'Access denied.', status: 403 };
  }
  if (!['open', 'responded', 'closed'].includes(nextStatus)) {
    return { error: 'Invalid enquiry status.', status: 400 };
  }

  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data: existing, error: fetchErr } = await client
      .from('property_enquiries')
      .select('*')
      .eq('id', enquiryId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { error: 'Enquiry not found.', status: 404 };
    }

    if (actor.role !== 'admin') {
      const prop = await getPropertyByIdRaw(existing.property_id);
      if (!prop || (prop.ownerId !== actor.id && existing.owner_id !== actor.id)) {
        return { error: 'You can only manage enquiries for your own listings.', status: 403 };
      }
    }

    const { data: updated, error: updErr } = await client
      .from('property_enquiries')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', enquiryId)
      .select('*')
      .single();

    if (updErr || !updated) {
      return { error: 'Failed to update enquiry status.', status: 500 };
    }

    return {
      enquiry: {
        id: updated.id,
        propertyId: updated.property_id,
        senderUserId: updated.sender_user_id,
        ownerId: updated.owner_id,
        senderName: updated.sender_name,
        senderEmail: updated.sender_email,
        senderPhone: updated.sender_phone || '',
        message: updated.message,
        status: updated.status,
        createdAt: updated.created_at,
      },
      status: 200,
    };
  }

  const allLocal = readLocalEnquiriesFile();
  const target = allLocal.find((e) => e.id === enquiryId);
  if (!target) {
    return { error: 'Enquiry not found.', status: 404 };
  }

  if (actor.role !== 'admin') {
    const prop = await getPropertyByIdRaw(target.propertyId);
    if (!prop || (prop.ownerId !== actor.id && target.ownerId !== actor.id)) {
      return { error: 'You can only manage enquiries for your own listings.', status: 403 };
    }
  }

  const updated: PropertyEnquiryRecord = { ...target, status: nextStatus };
  writeLocalEnquiriesFile(allLocal.map((e) => (e.id === enquiryId ? updated : e)));
  return { enquiry: updated, status: 200 };
}

// --- Historical Bengaluru Rental Dataset Insights (Isolated Read-Only) ---

export interface HistoricalRentalRecord {
  id: string;
  postedOn: string;
  bhk: number;
  rent: number;
  sizeSqFt: number;
  floor: string;
  areaType: string;
  locality: string;
  furnishingStatus: 'Furnished' | 'Semi-Furnished' | 'Unfurnished';
  tenantPreferred: string;
  bathrooms: number;
  pointOfContact: string;
}

export async function listHistoricalBengaluruInsights(): Promise<{
  records: HistoricalRentalRecord[];
  source: 'supabase-postgres' | 'local-csv-fallback';
}> {
  if (await useSupabaseProperties()) {
    const client = getSupabaseAdmin();
    if (client) {
      const PAGE_SIZE = 1000;
      const collected: HistoricalRentalRecord[] = [];
      let from = 0;

      while (true) {
        const { data, error } = await client
          .from('properties')
          .select('id, locality, rent, specs, created_at')
          .like('id', 'HIST-BLR-%')
          .eq('data_source_type', 'aggregate')
          .eq('is_sample', false)
          .is('owner_id', null)
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          console.error('Supabase listHistoricalBengaluruInsights error:', error.message);
          if (isRecoverableSupabaseReadError(error.message)) {
            resetSupabaseSchemaCache();
            break;
          }
          throw new Error('Failed to load historical Bengaluru dataset from Supabase.');
        }

        const rows = data || [];
        for (const row of rows as Array<{
          id: string;
          locality: string;
          rent: number;
          specs: Record<string, any> | null;
          created_at: string;
        }>) {
          const hist = (row.specs?.historicalDataset || {}) as Record<string, any>;
          const rawFurnishing = String(
            hist.furnishingStatus || row.specs?.furnishing || 'Semi-Furnished'
          );
          const furnishingStatus: HistoricalRentalRecord['furnishingStatus'] =
            rawFurnishing === 'Furnished' || rawFurnishing === 'Fully Furnished'
              ? 'Furnished'
              : rawFurnishing === 'Unfurnished'
                ? 'Unfurnished'
                : 'Semi-Furnished';

          const postedOnRaw = String(hist.postedOn || row.created_at || '').slice(0, 10);
          const occupancyMatch = String(row.specs?.occupancyOrType || '').match(/(\d+)\s*BHK/i);
          const bhk = Number(hist.bhk || occupancyMatch?.[1] || 1);

          collected.push({
            id: row.id,
            postedOn: postedOnRaw,
            bhk: Number.isFinite(bhk) && bhk > 0 ? bhk : 1,
            rent: Number(row.rent),
            sizeSqFt: Number(hist.sizeSqFt || row.specs?.areaSqFt || 0),
            floor: String(hist.floor || 'Unknown'),
            areaType: String(hist.areaType || 'Unknown'),
            locality: String(hist.areaLocality || row.locality || 'Unknown'),
            furnishingStatus,
            tenantPreferred: String(hist.tenantPreferred || 'Unknown'),
            bathrooms: Number(hist.bathrooms || 1),
            pointOfContact: String(hist.pointOfContact || 'Unknown'),
          });
        }

        if (rows.length < PAGE_SIZE) {
          return { records: collected, source: 'supabase-postgres' };
        }
        from += PAGE_SIZE;
      }
    }
  }

  // Fallback for offline/unit-test sandbox without Supabase credentials
  const { processBengaluruDataset, buildHistoricalPropertyId } = await import(
    './bengaluruDataset.ts'
  );
  const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
  return {
    records: cleanedRows.map((row) => ({
      id: buildHistoricalPropertyId(row),
      postedOn: row.postedOn,
      bhk: row.bhk,
      rent: row.rent,
      sizeSqFt: row.size,
      floor: row.floor,
      areaType: row.areaType,
      locality: row.areaLocality,
      furnishingStatus: row.furnishingStatus,
      tenantPreferred: row.tenantPreferred,
      bathrooms: row.bathroom,
      pointOfContact: row.pointOfContact,
    })),
    source: 'local-csv-fallback',
  };
}

