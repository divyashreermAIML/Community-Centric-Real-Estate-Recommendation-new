/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  DecisionPurpose,
  ProviderAccountType,
  SeekerOnboardingPreferences,
  UserPersona,
  UserProfile,
} from '../types/auth.ts';
import type {
  MarketplaceCategory,
  PreferredBhkOption,
  PreferredFurnishingOption,
  PropertyCategory,
  RecommendationPreferences,
  TransactionType,
} from '../types/property.ts';
import { normalizeLocalityName, normalizePropertyCategory } from '../utils/amenities.ts';
import { MARKETPLACE_CATEGORIES } from '../utils/marketplaceHelpers.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import { getSupabaseAdmin, getSupabaseEnvStatus } from './supabaseClient.ts';

export class PreferencesPersistenceError extends Error {
  statusCode: number;
  isMissingSchema: boolean;
  constructor(message: string, statusCode = 503, isMissingSchema = false) {
    super(message);
    this.name = 'PreferencesPersistenceError';
    this.statusCode = statusCode;
    this.isMissingSchema = isMissingSchema;
  }
}

export interface PreferencesStoreTestOverride {
  mode: 'default' | 'local-isolated' | 'mock-supabase';
  client?: any;
  configured?: boolean;
  tableReady?: boolean;
  tableProbeReason?: string;
}

let testOverride: PreferencesStoreTestOverride = { mode: 'default' };

export function setPreferencesStoreClientOverride(
  override?: PreferencesStoreTestOverride | null
): void {
  testOverride = override || { mode: 'default' };
}

export function isSupabaseConfiguredForPreferencesStore(): boolean {
  if (testOverride.mode === 'local-isolated') return false;
  if (testOverride.mode === 'mock-supabase') return testOverride.configured ?? true;
  return getSupabaseEnvStatus().configured;
}

function getPreferencesSupabaseClient(): any {
  if (testOverride.mode === 'local-isolated') return null;
  if (testOverride.mode === 'mock-supabase') return testOverride.client ?? null;
  return getSupabaseAdmin();
}

export interface StoredUserExtensionRecord {
  onboardingPreferences?: SeekerOnboardingPreferences;
  recommendationPreferences?: RecommendationPreferences;
  savedPropertyIds?: string[];
  providerAccountType?: ProviderAccountType;
  updatedAt: string;
}

interface StoredPlatformMetrics {
  propertyViewsById: Record<string, number>;
}

const DEFAULT_PREF_STATE: {
  users: Record<string, StoredUserExtensionRecord>;
  metrics: StoredPlatformMetrics;
} = {
  users: {},
  metrics: { propertyViewsById: {} },
};

let inMemoryState: typeof DEFAULT_PREF_STATE = {
  users: {},
  metrics: { propertyViewsById: {} },
};

const MAX_SAVED_PROPERTIES_PER_USER = 100;
const MAX_TRACKED_VIEW_PROPERTIES = 5000;
const VALID_PROPERTY_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

const VALID_PURPOSES = new Set<DecisionPurpose>([
  'Buy',
  'Rent',
  'Invest',
  'Commercial Lease',
]);

const VALID_PROVIDER_TYPES = new Set<ProviderAccountType>([
  'Individual Owner',
  'Landlord',
  'Real-Estate Agent / Broker',
  'Builder / Developer',
  'PG & Co-Living Operator',
]);

const LEGACY_PROVIDER_ALIASES: Record<string, ProviderAccountType> = {
  'Real Estate Agent': 'Real-Estate Agent / Broker',
  'Co-Living Operator': 'PG & Co-Living Operator',
};

function isMissingPreferencesTableError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('pgrst205') ||
    lower.includes('pgrst202') ||
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache')
  );
}

export function isMissingPreferencesSchemaError(err: unknown): boolean {
  if (err instanceof PreferencesPersistenceError && err.isMissingSchema) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err || '');
  return isMissingPreferencesTableError(message);
}

function formatSupabaseFailureMessage(context: string, rawMessage?: string): string {
  const msg = String(rawMessage || 'Unknown database error').trim();
  if (isMissingPreferencesTableError(msg)) {
    return `${context}: Required Supabase objects from supabase/migrations/005_user_preferences_and_metrics.sql are missing (${msg}). Refusing silent local fallback.`;
  }
  return `${context}: ${msg}. Refusing silent local fallback.`;
}

function createSupabasePreferencesError(context: string, rawMessage?: string): PreferencesPersistenceError {
  return new PreferencesPersistenceError(
    formatSupabaseFailureMessage(context, rawMessage),
    503,
    isMissingPreferencesTableError(rawMessage)
  );
}

function getPreferencesFilePath(): string | null {
  const dir = resolveWritableDataDir();
  return dir ? path.join(dir, 'user_preferences.json') : null;
}

function readLocalState(): typeof DEFAULT_PREF_STATE {
  const filePath = getPreferencesFilePath();
  if (!filePath) return inMemoryState;
  if (!fs.existsSync(filePath)) return { users: {}, metrics: { propertyViewsById: {} } };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return { users: {}, metrics: { propertyViewsById: {} } };
    }
    return {
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      metrics:
        parsed.metrics && typeof parsed.metrics === 'object'
          ? {
              propertyViewsById:
                parsed.metrics.propertyViewsById &&
                typeof parsed.metrics.propertyViewsById === 'object'
                  ? parsed.metrics.propertyViewsById
                  : {},
            }
          : { propertyViewsById: {} },
    };
  } catch {
    return { users: {}, metrics: { propertyViewsById: {} } };
  }
}

function writeLocalState(next: typeof DEFAULT_PREF_STATE): void {
  const filePath = getPreferencesFilePath();
  if (!filePath) {
    inMemoryState = next;
    return;
  }
  try {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err: any) {
    throw new PreferencesPersistenceError(
      `Failed writing local preferences storage: ${err?.message || 'filesystem error'}`,
      500
    );
  }
}

function requireConfiguredSupabaseClient() {
  const client = getPreferencesSupabaseClient();
  if (!client) {
    throw new PreferencesPersistenceError(
      'Supabase admin client unavailable despite configured database environment. Refusing silent local fallback.',
      503
    );
  }
  return client;
}

export async function getPreferencesStorageStatus(): Promise<{
  storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
  tablesReady: boolean;
  reason?: string | null;
}> {
  const configured = isSupabaseConfiguredForPreferencesStore();
  if (!configured) {
    return {
      storageMode: 'local-fallback',
      tablesReady: false,
      reason: 'Supabase credentials not configured in current runtime environment.',
    };
  }

  if (testOverride.mode === 'mock-supabase' && testOverride.tableReady !== undefined) {
    return {
      storageMode: testOverride.tableReady ? 'supabase-postgres' : 'supabase-unavailable',
      tablesReady: testOverride.tableReady,
      reason: testOverride.tableReady
        ? null
        : testOverride.tableProbeReason || 'Simulated Supabase preferences table unavailable.',
    };
  }

  const client = getPreferencesSupabaseClient();
  if (!client) {
    return {
      storageMode: 'supabase-unavailable',
      tablesReady: false,
      reason: 'Supabase admin client could not be initialized.',
    };
  }

  try {
    const [prefCheck, savedCheck, metricsCheck] = await Promise.all([
      client.from('user_preferences').select('user_id').limit(1),
      client.from('user_saved_properties').select('user_id').limit(1),
      client.from('property_view_metrics').select('property_id').limit(1),
    ]);
    const err = prefCheck.error || savedCheck.error || metricsCheck.error;
    if (err) {
      return {
        storageMode: 'supabase-unavailable',
        tablesReady: false,
        reason: isMissingPreferencesTableError(err.message)
          ? 'Migration 005 tables (user_preferences / user_saved_properties / property_view_metrics) have not been applied yet.'
          : err.message,
      };
    }
    return {
      storageMode: 'supabase-postgres',
      tablesReady: true,
      reason: null,
    };
  } catch (err: any) {
    return {
      storageMode: 'supabase-unavailable',
      tablesReady: false,
      reason: err?.message || 'Preferences storage probe failed.',
    };
  }
}

export function sanitizeOnboardingPayload(
  raw: Partial<SeekerOnboardingPreferences> | null | undefined
): SeekerOnboardingPreferences {
  const selectedCategories = Array.isArray(raw?.selectedCategories)
    ? raw.selectedCategories
        .map((c) => String(c).trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const selectedPurposes = Array.isArray(raw?.selectedPurposes)
    ? (raw.selectedPurposes
        .map((p) => String(p).trim() as DecisionPurpose)
        .filter((p) => VALID_PURPOSES.has(p))
        .slice(0, 4) as DecisionPurpose[])
    : [];

  const minBudget = Math.max(0, Math.round(Number(raw?.minBudget ?? 5000) || 0));
  const rawMax = Math.round(Number(raw?.maxBudget ?? 60000) || 60000);
  const maxBudget = Math.max(minBudget, rawMax);

  const preferredLocalities = Array.isArray(raw?.preferredLocalities)
    ? raw.preferredLocalities
        .map((l) => String(l).trim())
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const validBhk = ['Any', '1 BHK', '2 BHK', '3 BHK', '3+ BHK'] as const;
  const preferredBhk = validBhk.includes(raw?.preferredBhk as any)
    ? (raw!.preferredBhk as SeekerOnboardingPreferences['preferredBhk'])
    : 'Any';

  const validFurnishing = ['Any', 'Furnished', 'Semi-Furnished', 'Unfurnished'] as const;
  const preferredFurnishing = validFurnishing.includes(raw?.preferredFurnishing as any)
    ? (raw!.preferredFurnishing as SeekerOnboardingPreferences['preferredFurnishing'])
    : 'Any';

  const preferredAmenities = Array.isArray(raw?.preferredAmenities)
    ? raw.preferredAmenities
        .map((a) => String(a).trim())
        .filter(Boolean)
        .slice(0, 15)
    : [];

  const validCommute = ['Metro Priority', 'Walkable / Short Commute', 'Flexible'] as const;
  const commutePreference = validCommute.includes(raw?.commutePreference as any)
    ? (raw!.commutePreference as SeekerOnboardingPreferences['commutePreference'])
    : 'Flexible';

  return {
    completed: Boolean(raw?.completed),
    skipped: Boolean(raw?.skipped),
    selectedCategories,
    selectedPurposes,
    minBudget,
    maxBudget,
    preferredLocalities,
    preferredBhk,
    preferredFurnishing,
    preferredAmenities,
    commutePreference,
    updatedAt: new Date().toISOString(),
  };
}

const VALID_USER_PERSONAS = new Set<UserPersona>([
  'Student',
  'Working Professional',
  'Family',
  'Startup / Business',
]);

const VALID_BHK_OPTIONS = new Set<PreferredBhkOption>([
  'Any',
  '1 BHK',
  '2 BHK',
  '3 BHK',
  '3+ BHK',
]);

const VALID_FURNISHING_OPTIONS = new Set<PreferredFurnishingOption>([
  'Any',
  'Furnished',
  'Semi-Furnished',
  'Unfurnished',
]);

export function sanitizeRecommendationPreferences(
  raw: Partial<RecommendationPreferences> | null | undefined,
  preserveUpdatedAt = false
): RecommendationPreferences {
  const userType: UserPersona = VALID_USER_PERSONAS.has(raw?.userType as UserPersona)
    ? (raw!.userType as UserPersona)
    : 'Student';

  const rawCategory = String(raw?.preferredCategory || 'All').trim();
  const normalizedCat =
    rawCategory === 'All' ? 'All' : normalizePropertyCategory(rawCategory) || 'All';
  const preferredCategory = (
    normalizedCat === 'Student PG' ||
    normalizedCat === 'Residential' ||
    normalizedCat === 'Commercial'
      ? normalizedCat
      : 'All'
  ) as PropertyCategory | 'All';

  const rawTx = String(raw?.preferredTransactionType || 'All').trim();
  const preferredTransactionType: TransactionType | 'All' =
    rawTx === 'Rent' || rawTx === 'Buy' ? rawTx : 'All';

  const rawMkt = String(raw?.preferredMarketplaceCategory || 'All').trim();
  const preferredMarketplaceCategory: MarketplaceCategory | 'All' = (
    MARKETPLACE_CATEGORIES as readonly string[]
  ).includes(rawMkt)
    ? (rawMkt as MarketplaceCategory)
    : 'All';

  const rawLocality = String(raw?.targetLocality || 'All Localities').trim();
  const targetLocality =
    !rawLocality || rawLocality.toLowerCase() === 'all localities'
      ? 'All Localities'
      : normalizeLocalityName(rawLocality) || 'All Localities';

  const minBudget = Math.max(0, Math.round(Number(raw?.minBudget ?? 5000) || 0));
  const rawMax = Math.max(1000, Math.round(Number(raw?.maxBudget ?? 60000) || 60000));
  const maxBudget = Math.max(minBudget, rawMax);

  const rawDist = Number(raw?.maxDistanceKm ?? 3.5);
  const maxDistanceKm = Number.isFinite(rawDist)
    ? Math.min(25, Math.max(0.5, Math.round(rawDist * 10) / 10))
    : 3.5;

  const requiredAmenities = Array.isArray(raw?.requiredAmenities)
    ? Array.from(
        new Set(
          raw.requiredAmenities
            .map((a) => String(a || '').trim())
            .filter(Boolean)
            .slice(0, 25)
        )
      )
    : [];

  const requiresMetro = Boolean(raw?.requiresMetro);
  const rawCommunity = Number(raw?.minCommunityScore ?? 75);
  const minCommunityScore = Number.isFinite(rawCommunity)
    ? Math.min(100, Math.max(0, Math.round(rawCommunity)))
    : 75;

  const rawBhk = String(raw?.preferredBhk || 'Any').trim() as PreferredBhkOption;
  const preferredBhk: PreferredBhkOption =
    preferredCategory === 'Student PG' || preferredCategory === 'Commercial'
      ? 'Any'
      : VALID_BHK_OPTIONS.has(rawBhk)
        ? rawBhk
        : 'Any';

  const rawFurnishing = String(raw?.preferredFurnishing || 'Any').trim() as PreferredFurnishingOption;
  const preferredFurnishing: PreferredFurnishingOption = VALID_FURNISHING_OPTIONS.has(rawFurnishing)
    ? rawFurnishing
    : 'Any';

  const sanitizeWeight = (val: unknown, fallback: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.min(100, Math.max(1, Math.round(n)));
  };

  const weights = {
    budget: sanitizeWeight(raw?.weights?.budget, 30),
    location: sanitizeWeight(raw?.weights?.location, 25),
    amenities: sanitizeWeight(raw?.weights?.amenities, 20),
    transport: sanitizeWeight(raw?.weights?.transport, 15),
    community: sanitizeWeight(raw?.weights?.community, 10),
  };

  const updatedAt =
    preserveUpdatedAt && typeof raw?.updatedAt === 'string' && raw.updatedAt.trim()
      ? raw.updatedAt
      : new Date().toISOString();

  return {
    userType,
    preferredCategory,
    preferredTransactionType,
    preferredMarketplaceCategory,
    targetLocality,
    minBudget,
    maxBudget,
    maxDistanceKm,
    requiredAmenities,
    requiresMetro,
    minCommunityScore,
    preferredBhk,
    preferredFurnishing,
    strictLocality: raw?.strictLocality !== false,
    strictCategory: raw?.strictCategory !== false,
    strictBudget: raw?.strictBudget !== false,
    weights,
    updatedAt,
  };
}

function extractPreferencesEnvelope(rawJson: unknown): {
  onboardingPreferences?: SeekerOnboardingPreferences;
  recommendationPreferences?: RecommendationPreferences;
} {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    return {};
  }
  const record = rawJson as Record<string, unknown>;
  const { _recommendationPreferences, ...rest } = record;

  const hasOnboardingFields =
    'completed' in rest ||
    'skipped' in rest ||
    Array.isArray(rest.selectedCategories) ||
    Array.isArray(rest.selectedPurposes) ||
    Array.isArray(rest.preferredLocalities);

  const onboardingPreferences = hasOnboardingFields
    ? (rest as unknown as SeekerOnboardingPreferences)
    : undefined;

  const recommendationPreferences =
    _recommendationPreferences &&
    typeof _recommendationPreferences === 'object' &&
    !Array.isArray(_recommendationPreferences)
      ? sanitizeRecommendationPreferences(
          _recommendationPreferences as Partial<RecommendationPreferences>,
          true
        )
      : undefined;

  return {
    ...(onboardingPreferences ? { onboardingPreferences } : {}),
    ...(recommendationPreferences ? { recommendationPreferences } : {}),
  };
}

function buildExtensionRecord(
  prefRow: {
    onboarding_preferences?: unknown;
    provider_account_type?: ProviderAccountType | null;
    updated_at?: string;
  } | null,
  savedRows: Array<{ property_id: string; created_at?: string }>
): StoredUserExtensionRecord | null {
  const savedPropertyIds = savedRows
    .map((r) => String(r.property_id || '').trim())
    .filter(Boolean)
    .slice(0, MAX_SAVED_PROPERTIES_PER_USER);

  const extracted = extractPreferencesEnvelope(prefRow?.onboarding_preferences);

  if (
    !prefRow &&
    savedPropertyIds.length === 0 &&
    !extracted.onboardingPreferences &&
    !extracted.recommendationPreferences
  ) {
    return null;
  }

  return {
    ...(extracted.onboardingPreferences
      ? { onboardingPreferences: extracted.onboardingPreferences }
      : {}),
    ...(extracted.recommendationPreferences
      ? { recommendationPreferences: extracted.recommendationPreferences }
      : {}),
    ...(savedPropertyIds.length > 0 ? { savedPropertyIds } : {}),
    ...(prefRow?.provider_account_type
      ? { providerAccountType: prefRow.provider_account_type }
      : {}),
    updatedAt:
      prefRow?.updated_at || savedRows[0]?.created_at || new Date().toISOString(),
  };
}

export async function getUserPreferencesExtension(
  userId: string
): Promise<StoredUserExtensionRecord | null> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return null;

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const [prefRes, savedRes] = await Promise.all([
      client
        .from('user_preferences')
        .select('onboarding_preferences, provider_account_type, updated_at')
        .eq('user_id', cleanUserId)
        .maybeSingle(),
      client
        .from('user_saved_properties')
        .select('property_id, created_at')
        .eq('user_id', cleanUserId)
        .order('created_at', { ascending: false })
        .limit(MAX_SAVED_PROPERTIES_PER_USER),
    ]);

    if (prefRes.error) {
      throw createSupabasePreferencesError(
        'Failed loading user preferences from Supabase',
        prefRes.error.message
      );
    }
    if (savedRes.error) {
      throw createSupabasePreferencesError(
        'Failed loading saved watchlist from Supabase',
        savedRes.error.message
      );
    }

    return buildExtensionRecord(prefRes.data || null, savedRes.data || []);
  }

  const state = readLocalState();
  return state.users[cleanUserId] || null;
}

export async function hydrateUserProfile(user: UserProfile): Promise<UserProfile> {
  const ext = await getUserPreferencesExtension(user.id);
  if (!ext) return user;
  return {
    ...user,
    ...(ext.onboardingPreferences ? { onboardingPreferences: ext.onboardingPreferences } : {}),
    ...(ext.recommendationPreferences
      ? { recommendationPreferences: ext.recommendationPreferences }
      : {}),
    ...(Array.isArray(ext.savedPropertyIds) ? { savedPropertyIds: ext.savedPropertyIds } : {}),
    ...(ext.providerAccountType ? { providerAccountType: ext.providerAccountType } : {}),
  };
}

export async function hydrateUserProfilesList(users: UserProfile[]): Promise<UserProfile[]> {
  if (users.length === 0) return [];

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const userIds = Array.from(new Set(users.map((u) => u.id).filter(Boolean)));
    if (userIds.length === 0) return users;

    const [prefsRes, savedRes] = await Promise.all([
      client
        .from('user_preferences')
        .select('user_id, onboarding_preferences, provider_account_type, updated_at')
        .in('user_id', userIds),
      client
        .from('user_saved_properties')
        .select('user_id, property_id, created_at')
        .in('user_id', userIds)
        .order('created_at', { ascending: false }),
    ]);

    if (prefsRes.error) {
      throw createSupabasePreferencesError(
        'Failed loading user preferences list from Supabase',
        prefsRes.error.message
      );
    }
    if (savedRes.error) {
      throw createSupabasePreferencesError(
        'Failed loading saved properties list from Supabase',
        savedRes.error.message
      );
    }

    const prefByUserId = new Map<string, any>();
    for (const row of prefsRes.data || []) {
      prefByUserId.set(row.user_id, row);
    }

    const savedByUserId = new Map<string, Array<{ property_id: string; created_at?: string }>>();
    for (const row of savedRes.data || []) {
      const list = savedByUserId.get(row.user_id) || [];
      if (list.length < MAX_SAVED_PROPERTIES_PER_USER) {
        list.push(row);
        savedByUserId.set(row.user_id, list);
      }
    }

    return users.map((user) => {
      const ext = buildExtensionRecord(
        prefByUserId.get(user.id) || null,
        savedByUserId.get(user.id) || []
      );
      if (!ext) return user;
      return {
        ...user,
        ...(ext.onboardingPreferences ? { onboardingPreferences: ext.onboardingPreferences } : {}),
        ...(ext.recommendationPreferences
          ? { recommendationPreferences: ext.recommendationPreferences }
          : {}),
        ...(Array.isArray(ext.savedPropertyIds) ? { savedPropertyIds: ext.savedPropertyIds } : {}),
        ...(ext.providerAccountType ? { providerAccountType: ext.providerAccountType } : {}),
      };
    });
  }

  const state = readLocalState();
  return users.map((user) => {
    const ext = state.users[user.id];
    if (!ext) return user;
    return {
      ...user,
      ...(ext.onboardingPreferences ? { onboardingPreferences: ext.onboardingPreferences } : {}),
      ...(ext.recommendationPreferences
        ? { recommendationPreferences: ext.recommendationPreferences }
        : {}),
      ...(Array.isArray(ext.savedPropertyIds) ? { savedPropertyIds: ext.savedPropertyIds } : {}),
      ...(ext.providerAccountType ? { providerAccountType: ext.providerAccountType } : {}),
    };
  });
}

export async function saveUserOnboardingPreferences(
  userId: string,
  payload: Partial<SeekerOnboardingPreferences>
): Promise<SeekerOnboardingPreferences> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) {
    throw new PreferencesPersistenceError('Authenticated user ID is required.', 400);
  }

  const clean = sanitizeOnboardingPayload(payload);
  const now = new Date().toISOString();

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const { data: existingRow, error: readError } = await client
      .from('user_preferences')
      .select('onboarding_preferences')
      .eq('user_id', cleanUserId)
      .maybeSingle();

    if (readError) {
      throw createSupabasePreferencesError(
        'Failed loading existing preferences before saving onboarding',
        readError.message
      );
    }

    const existingEnvelope = extractPreferencesEnvelope(existingRow?.onboarding_preferences);
    const nextJson = existingEnvelope.recommendationPreferences
      ? {
          ...clean,
          _recommendationPreferences: existingEnvelope.recommendationPreferences,
        }
      : clean;

    // Atomic column-scoped upsert: omits provider_account_type so concurrent
    // provider updates are never overwritten.
    const { error } = await client.from('user_preferences').upsert(
      {
        user_id: cleanUserId,
        onboarding_preferences: nextJson,
        updated_at: now,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      throw createSupabasePreferencesError(
        'Failed saving onboarding preferences to Supabase',
        error.message
      );
    }

    return clean;
  }

  const state = readLocalState();
  const existing = state.users[cleanUserId] || { updatedAt: now };
  state.users[cleanUserId] = {
    ...existing,
    onboardingPreferences: clean,
    updatedAt: now,
  };
  writeLocalState(state);
  return clean;
}

export async function getUserRecommendationPreferences(
  userId: string
): Promise<RecommendationPreferences | null> {
  const ext = await getUserPreferencesExtension(userId);
  return ext?.recommendationPreferences ?? null;
}

export async function saveUserRecommendationPreferences(
  userId: string,
  payload: Partial<RecommendationPreferences>
): Promise<RecommendationPreferences> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) {
    throw new PreferencesPersistenceError('Authenticated user ID is required.', 400);
  }

  const clean = sanitizeRecommendationPreferences(payload);
  const now = new Date().toISOString();

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const { data: existingRow, error: readError } = await client
      .from('user_preferences')
      .select('onboarding_preferences')
      .eq('user_id', cleanUserId)
      .maybeSingle();

    if (readError) {
      throw createSupabasePreferencesError(
        'Failed reading user preferences before saving recommendation settings',
        readError.message
      );
    }

    const existingEnvelope = extractPreferencesEnvelope(existingRow?.onboarding_preferences);
    const nextJson = existingEnvelope.onboardingPreferences
      ? {
          ...existingEnvelope.onboardingPreferences,
          _recommendationPreferences: clean,
        }
      : { _recommendationPreferences: clean };

    // Atomic column-scoped upsert: preserves existing onboarding_preferences and
    // omits provider_account_type so concurrent provider updates are never overwritten.
    const { error } = await client.from('user_preferences').upsert(
      {
        user_id: cleanUserId,
        onboarding_preferences: nextJson,
        updated_at: now,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      throw createSupabasePreferencesError(
        'Failed saving recommendation preferences to Supabase',
        error.message
      );
    }

    return clean;
  }

  const state = readLocalState();
  const existing = state.users[cleanUserId] || { updatedAt: now };
  state.users[cleanUserId] = {
    ...existing,
    recommendationPreferences: clean,
    updatedAt: now,
  };
  writeLocalState(state);
  return clean;
}

export function normalizeProviderAccountTypeInput(
  providerType: string | undefined
): ProviderAccountType | undefined {
  if (!providerType) return undefined;
  const trimmed = providerType.trim();
  const resolved = LEGACY_PROVIDER_ALIASES[trimmed] || trimmed;
  if (!VALID_PROVIDER_TYPES.has(resolved as ProviderAccountType)) {
    return undefined;
  }
  return resolved as ProviderAccountType;
}

export async function saveProviderAccountType(
  userId: string,
  providerType: string | undefined
): Promise<ProviderAccountType | undefined> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return undefined;

  const typed = normalizeProviderAccountTypeInput(providerType);
  if (!typed) return undefined;

  const now = new Date().toISOString();

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    // Atomic column-scoped upsert: omits onboarding_preferences so concurrent
    // onboarding preference updates are never overwritten.
    const { error } = await client.from('user_preferences').upsert(
      {
        user_id: cleanUserId,
        provider_account_type: typed,
        updated_at: now,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      throw createSupabasePreferencesError(
        'Failed saving provider account type to Supabase',
        error.message
      );
    }

    return typed;
  }

  const state = readLocalState();
  const existing = state.users[cleanUserId] || { updatedAt: now };
  state.users[cleanUserId] = {
    ...existing,
    providerAccountType: typed,
    updatedAt: now,
  };
  writeLocalState(state);
  return typed;
}

export async function toggleUserSavedProperty(
  userId: string,
  propertyId: string
): Promise<{
  savedPropertyIds: string[];
  saved: boolean;
}> {
  const cleanUserId = String(userId || '').trim();
  const cleanPropId = String(propertyId || '').trim();

  if (!cleanUserId) {
    throw new PreferencesPersistenceError('Authenticated user ID is required.', 400);
  }
  if (!cleanPropId || !VALID_PROPERTY_ID_PATTERN.test(cleanPropId)) {
    throw new PreferencesPersistenceError('Valid propertyId is required.', 400);
  }

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const { data: existingRow, error: checkError } = await client
      .from('user_saved_properties')
      .select('property_id')
      .eq('user_id', cleanUserId)
      .eq('property_id', cleanPropId)
      .maybeSingle();

    if (checkError) {
      throw createSupabasePreferencesError(
        'Failed checking saved property state in Supabase',
        checkError.message
      );
    }

    let saved = false;
    if (existingRow) {
      const { error: deleteError } = await client
        .from('user_saved_properties')
        .delete()
        .eq('user_id', cleanUserId)
        .eq('property_id', cleanPropId);

      if (deleteError) {
        throw createSupabasePreferencesError(
          'Failed removing saved property from Supabase',
          deleteError.message
        );
      }
      saved = false;
    } else {
      const { error: upsertError } = await client
        .from('user_saved_properties')
        .upsert(
          {
            user_id: cleanUserId,
            property_id: cleanPropId,
          },
          { onConflict: 'user_id,property_id' }
        );

      if (upsertError) {
        throw createSupabasePreferencesError(
          'Failed saving property to Supabase watchlist',
          upsertError.message
        );
      }
      saved = true;
    }

    const { data: listRows, error: listError } = await client
      .from('user_saved_properties')
      .select('property_id, created_at')
      .eq('user_id', cleanUserId)
      .order('created_at', { ascending: false })
      .limit(MAX_SAVED_PROPERTIES_PER_USER + 10);

    if (listError) {
      throw createSupabasePreferencesError(
        'Failed reading updated watchlist from Supabase',
        listError.message
      );
    }

    const rows = listRows || [];
    if (rows.length > MAX_SAVED_PROPERTIES_PER_USER) {
      const overflowIds = rows
        .slice(MAX_SAVED_PROPERTIES_PER_USER)
        .map((r: any) => String(r.property_id));
      if (overflowIds.length > 0) {
        await client
          .from('user_saved_properties')
          .delete()
          .eq('user_id', cleanUserId)
          .in('property_id', overflowIds);
      }
    }

    return {
      savedPropertyIds: rows
        .slice(0, MAX_SAVED_PROPERTIES_PER_USER)
        .map((r: any) => String(r.property_id)),
      saved,
    };
  }

  const state = readLocalState();
  const existing = state.users[cleanUserId] || { updatedAt: new Date().toISOString() };
  const currentIds = Array.isArray(existing.savedPropertyIds)
    ? [...existing.savedPropertyIds]
    : [];
  const idx = currentIds.indexOf(cleanPropId);
  let saved = false;
  if (idx >= 0) {
    currentIds.splice(idx, 1);
    saved = false;
  } else {
    currentIds.unshift(cleanPropId);
    saved = true;
  }
  state.users[cleanUserId] = {
    ...existing,
    savedPropertyIds: currentIds.slice(0, MAX_SAVED_PROPERTIES_PER_USER),
    updatedAt: new Date().toISOString(),
  };
  writeLocalState(state);
  return { savedPropertyIds: state.users[cleanUserId].savedPropertyIds || [], saved };
}

export async function incrementPropertyViewCount(propertyId: string): Promise<number> {
  const cleanId = String(propertyId || '').trim();
  if (!cleanId || !VALID_PROPERTY_ID_PATTERN.test(cleanId) || cleanId.startsWith('HIST-BLR-')) {
    return 0;
  }

  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const { data, error } = await client.rpc('increment_property_view_count', {
      p_property_id: cleanId,
    });

    if (error) {
      throw createSupabasePreferencesError(
        'Failed incrementing property view metric in Supabase',
        error.message
      );
    }

    const numeric = Number(data ?? 0);
    return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric) : 0;
  }

  const state = readLocalState();
  const keys = Object.keys(state.metrics.propertyViewsById);
  if (!(cleanId in state.metrics.propertyViewsById) && keys.length >= MAX_TRACKED_VIEW_PROPERTIES) {
    return 0;
  }
  const current = Number(state.metrics.propertyViewsById[cleanId] || 0);
  const next = current + 1;
  state.metrics.propertyViewsById[cleanId] = next;
  writeLocalState(state);
  return next;
}

export async function getAllPropertyViewCounts(): Promise<Record<string, number>> {
  if (isSupabaseConfiguredForPreferencesStore()) {
    const client = requireConfiguredSupabaseClient();
    const { data, error } = await client
      .from('property_view_metrics')
      .select('property_id, view_count')
      .order('view_count', { ascending: false })
      .limit(MAX_TRACKED_VIEW_PROPERTIES);

    if (error) {
      throw createSupabasePreferencesError(
        'Failed reading property view metrics from Supabase',
        error.message
      );
    }

    const result: Record<string, number> = {};
    for (const row of data || []) {
      const propId = String(row.property_id || '').trim();
      const count = Number(row.view_count || 0);
      if (propId && Number.isFinite(count) && count >= 0) {
        result[propId] = Math.round(count);
      }
    }
    return result;
  }

  return readLocalState().metrics.propertyViewsById;
}
