import type { Property, RecommendationPreferences, VerificationStatus } from '../types/property.ts';
import { INITIAL_PROPERTIES } from '../data/initialProperties.ts';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../data/illustrativeDemoProperties.ts';
import { COMPARATIVE_SAMPLE_PROPERTIES } from '../data/comparativeSampleProperties.ts';
import { MARKETPLACE_EXPANSION_SAMPLE_PROPERTIES } from '../data/marketplaceDemoProperties.ts';
import { resolvePropertyImageUrl } from './imageUtils.ts';
import {
  isApprovedPublicProperty,
  normalizePropertySourceDetails,
} from './propertySource.ts';
import type {
  CurrentMarketBenchmarkRecord,
  CurrentMarketSummaryResponse,
} from './currentMarketBenchmark.ts';

const PROPERTIES_STORAGE_KEY = 'creds_bengaluru_properties_v2';
const LEGACY_STORAGE_KEY = 'creds_bengaluru_properties_v1';
const PREFERENCES_STORAGE_KEY = 'creds_guest_preferences_v1';
const COMPARE_STORAGE_KEY = 'creds_compare_ids_v1';

export const DEFAULT_PREFERENCES: RecommendationPreferences = {
  userType: 'Student',
  preferredCategory: 'All',
  targetLocality: 'All Localities',
  minBudget: 5000,
  maxBudget: 60000,
  maxDistanceKm: 3.5,
  requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
  requiresMetro: false,
  minCommunityScore: 75,
  preferredBhk: 'Any',
  preferredFurnishing: 'Any',
  strictLocality: true,
  strictCategory: true,
  strictBudget: true,
  weights: {
    budget: 30,
    location: 25,
    amenities: 20,
    transport: 15,
    community: 10
  }
};

const sanitizeAndNormalizeProperties = (props: Property[]): Property[] => {
  const pendingSampleIds = new Set(['PROP-BLR-004', 'PROP-BLR-009']);
  return props.map((p) => {
    const isPendingSample = pendingSampleIds.has(p.id) && p.approvalStatus !== 'approved';
    const approvalStatus = p.approvalStatus || (isPendingSample ? 'pending' : 'approved');
    const isPublished =
      typeof p.isPublished === 'boolean' ? p.isPublished : approvalStatus === 'approved';
    const isGenuine =
      Boolean(p.sourceDetails?.isGenuineManualImport) ||
      String(p.id || '').startsWith('GEN-BLR-');
    const isSample = isGenuine
      ? false
      : typeof p.isSample === 'boolean'
        ? p.isSample
        : p.dataSourceType === 'sample' ||
          p.sourceDetails?.sourceCategory === 'sample_dataset' ||
          !p.isCustomAdded;

    // Sample listings must NEVER be marked as Verified real-world properties
    const safeVerificationStatus: VerificationStatus =
      isSample && p.verificationStatus === 'Verified'
        ? 'Demo Verified'
        : p.verificationStatus;

    const updatedAt = p.updatedAt || p.sourceDetails?.lastUpdatedAt || p.createdAt;
    const baseProp: Property = {
      ...p,
      approvalStatus,
      isPublished,
      isPrivate: Boolean(p.isPrivate),
      isSample,
      dataSourceType: isSample ? 'sample' : p.dataSourceType || 'verified',
      verificationStatus: safeVerificationStatus,
      imageUrl: resolvePropertyImageUrl(p.imageUrl, p.category),
      updatedAt,
    };

    return {
      ...baseProp,
      sourceDetails: normalizePropertySourceDetails(baseProp),
    };
  });
};

export const isPubliclyVisibleProperty = (p: Property): boolean => {
  return isApprovedPublicProperty(p);
};

export function dedupePropertiesById(props: Property[]): Property[] {
  const seen = new Set<string>();
  const unique: Property[] = [];
  for (const prop of props) {
    if (!prop || typeof prop.id !== 'string') continue;
    const id = prop.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(prop);
  }
  return unique;
}

export function mergePropertyListsWithoutDuplicates(
  primary: Property[],
  secondary: Property[]
): Property[] {
  return dedupePropertiesById([...primary, ...secondary]);
}

export const getStoredProperties = (): Property[] => {
  const defaultCatalog = [
    ...INITIAL_PROPERTIES,
    ...ILLUSTRATIVE_DEMO_PROPERTIES,
    ...COMPARATIVE_SAMPLE_PROPERTIES,
  ];

  try {
    if (typeof localStorage === 'undefined') {
      return dedupePropertiesById(sanitizeAndNormalizeProperties(defaultCatalog)).filter(
        isPubliclyVisibleProperty
      );
    }

    let raw = localStorage.getItem(PROPERTIES_STORAGE_KEY);
    if (!raw) {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        raw = legacyRaw;
      }
    }

    if (!raw) {
      const seeded = dedupePropertiesById(sanitizeAndNormalizeProperties(defaultCatalog));
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(seeded));
      return seeded.filter(isPubliclyVisibleProperty);
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = dedupePropertiesById(sanitizeAndNormalizeProperties(defaultCatalog));
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(seeded));
      return seeded.filter(isPubliclyVisibleProperty);
    }

    const merged = mergePropertyListsWithoutDuplicates(parsed as Property[], [
      ...ILLUSTRATIVE_DEMO_PROPERTIES,
      ...COMPARATIVE_SAMPLE_PROPERTIES,
    ]);

    const sanitized = dedupePropertiesById(sanitizeAndNormalizeProperties(merged));
    localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(sanitized));
    return sanitized.filter(isPubliclyVisibleProperty);
  } catch (err) {
    console.error('Failed reading properties from storage', err);
    return dedupePropertiesById(sanitizeAndNormalizeProperties(defaultCatalog)).filter(
      isPubliclyVisibleProperty
    );
  }
};

export const saveProperties = (properties: Property[]) => {
  try {
    const normalized = dedupePropertiesById(sanitizeAndNormalizeProperties(properties));
    const publicOnly = normalized.filter(isPubliclyVisibleProperty);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(publicOnly));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('properties-updated', { detail: publicOnly }));
    }
  } catch (err) {
    console.error('Failed saving properties to storage', err);
  }
};

// --- Backend API Integration Helpers (Phase 2) ---

export type AuthFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface PublicPropertiesLoadResult {
  properties: Property[];
  source: 'api' | 'local-fallback';
  emptyBackendCatalog: boolean;
  warning: string | null;
}

export const fetchPublicPropertiesWithStatus = async (options?: {
  fetcher?: typeof fetch;
  fallbackProperties?: Property[];
}): Promise<PublicPropertiesLoadResult> => {
  const fetcher = options?.fetcher ?? fetch;
  const readSafeFallback = (): Property[] =>
    dedupePropertiesById(
      sanitizeAndNormalizeProperties(options?.fallbackProperties ?? getStoredProperties())
    ).filter(isPubliclyVisibleProperty);

  try {
    const res = await fetcher('/api/properties', { credentials: 'include' });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (!res.ok) {
      const apiMsg =
        data && typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `Backend property service returned HTTP ${res.status}.`;
      return {
        properties: readSafeFallback(),
        source: 'local-fallback',
        emptyBackendCatalog: false,
        warning: `${apiMsg} Displaying preserved Bengaluru sample listings.`,
      };
    }

    if (!data || typeof data !== 'object' || !Array.isArray(data.properties)) {
      return {
        properties: readSafeFallback(),
        source: 'local-fallback',
        emptyBackendCatalog: false,
        warning:
          'Backend property service returned an unexpected response format. Displaying preserved Bengaluru sample listings.',
      };
    }

    const normalizedApi = dedupePropertiesById(
      sanitizeAndNormalizeProperties(data.properties as Property[])
    );

    if (normalizedApi.length === 0) {
      // Do NOT overwrite valid local sample/cached properties with an empty array when
      // the unfiltered catalog endpoint returns 0 rows (indicates uninitialized/unseeded DB).
      const fallback = readSafeFallback();
      return {
        properties: fallback,
        source: 'local-fallback',
        emptyBackendCatalog: true,
        warning:
          'The backend returned 0 published properties (database initialization or seeding may be incomplete). Displaying local Bengaluru sample listings as a fallback.',
      };
    }

    saveProperties(normalizedApi);
    return {
      properties: normalizedApi,
      source: 'api',
      emptyBackendCatalog: false,
      warning: null,
    };
  } catch (err: any) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'Unable to reach the backend property catalog.';
    return {
      properties: readSafeFallback(),
      source: 'local-fallback',
      emptyBackendCatalog: false,
      warning: `${reason} Displaying preserved Bengaluru sample listings.`,
    };
  }
};

export const fetchPublicPropertiesFromApi = async (): Promise<Property[]> => {
  const result = await fetchPublicPropertiesWithStatus();
  if (result.source !== 'api') {
    throw new Error(result.warning || 'Failed to load published properties.');
  }
  return result.properties;
};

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

export interface HistoricalDatasetMeta {
  readonly datasetTitle: string;
  readonly sourceCsvIdentifier: string;
  readonly datasetPeriod: string;
  readonly cleaningPipeline: string;
  readonly unavailableFields: readonly string[];
  readonly attributionGapNote: string;
}

export interface HistoricalInsightsResponse {
  records: HistoricalRentalRecord[];
  totalCount: number;
  source: 'supabase-postgres' | 'local-csv-fallback';
  notice: string;
  readonly datasetMeta?: HistoricalDatasetMeta;
}

export const fetchHistoricalInsightsFromApi = async (): Promise<HistoricalInsightsResponse> => {
  const res = await fetch('/api/historical-insights', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load historical Bengaluru rental dataset.');
  }
  return data as HistoricalInsightsResponse;
};

export interface MlModelInfoResponse {
  modelName: string;
  primaryModelId: 'random_forest';
  trainedAt: string;
  randomSeed: number;
  split: {
    strategy: string;
    trainRatio: number;
    trainCount: number;
    testCount: number;
  };
  datasetMetadata: {
    datasetName: string;
    cityScope: string;
    dateRange: { earliest: string; latest: string };
    totalCleanedRows: number;
    uniqueLocalitiesCount: number;
    rentDistribution: {
      min: number;
      p25: number;
      median: number;
      mean: number;
      p75: number;
      max: number;
    };
  };
  evaluationMetrics: {
    primary: import('./mlRentModel').ModelEvaluationMetrics;
    comparison: import('./mlRentModel').ModelEvaluationMetrics[];
    testResidualCoverage: {
      treeIntervalEmpiricalCoveragePercent: number;
      testMeanAbsoluteErrorInr: number;
      testRmseInr: number;
    };
  };
  featureImportances: import('./mlRentModel').GlobalFeatureImportance[];
  disclaimer: string;
}

export const fetchMlModelInfoFromApi = async (): Promise<MlModelInfoResponse> => {
  const res = await fetch('/api/ml/model-info', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load ML model metadata.');
  }
  return data as MlModelInfoResponse;
};

export const fetchMlPropertyPredictionsFromApi = async (): Promise<{
  modelInfo: MlModelInfoResponse;
  predictionsByPropertyId: Record<string, import('./mlRentModel').RentPredictionResult>;
}> => {
  const res = await fetch('/api/ml/property-predictions', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load ML rental estimates.');
  }
  return data as {
    modelInfo: MlModelInfoResponse;
    predictionsByPropertyId: Record<string, import('./mlRentModel').RentPredictionResult>;
  };
};

export const predictRentViaApi = async (
  payload: import('./mlRentModel').RentPredictionInput
): Promise<import('./mlRentModel').RentPredictionResult> => {
  const res = await fetch('/api/predict-rent', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to calculate ML rental price estimate.');
  }
  return data.prediction as import('./mlRentModel').RentPredictionResult;
};

export interface CurrentMarketApiResponse extends CurrentMarketSummaryResponse {
  filteredBenchmarks?: CurrentMarketBenchmarkRecord[];
}

export const fetchCurrentMarketFromApi = async (params?: {
  locality?: string;
  bhk?: string;
}): Promise<CurrentMarketApiResponse> => {
  const query = new URLSearchParams();
  if (params?.locality) query.set('locality', params.locality);
  if (params?.bhk) query.set('bhk', params.bhk);
  const qs = query.toString();
  const res = await fetch(`/api/current-market${qs ? `?${qs}` : ''}`, {
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load current Bengaluru rental market data.');
  }
  return data as CurrentMarketApiResponse;
};

export const refreshCurrentMarketViaApi = async (
  authFetch: AuthFetchFn
): Promise<CurrentMarketSummaryResponse> => {
  const res = await authFetch('/api/admin/current-market/refresh', {
    method: 'POST',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to refresh current rental market benchmarks.');
  }
  return data as CurrentMarketSummaryResponse;
};

export const fetchManageablePropertiesFromApi = async (
  authFetch: AuthFetchFn
): Promise<Property[]> => {
  const res = await authFetch('/api/manage/properties');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load management properties.');
  }
  return sanitizeAndNormalizeProperties(data.properties || []);
};

export const createPropertyViaApi = async (
  authFetch: AuthFetchFn,
  payload: Omit<Property, 'id' | 'createdAt'>
): Promise<Property> => {
  const res = await authFetch('/api/properties', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create property listing.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export const updatePropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  updates: Partial<Property>
): Promise<Property> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update property listing.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export const deletePropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string
): Promise<void> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to delete property listing.');
  }
};

export type AdminVerificationClientDecision =
  | 'approve'
  | 'reject'
  | 'changes_requested'
  | 'pending'
  | 'publish'
  | 'unpublish';

export const verifyPropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  decision: AdminVerificationClientDecision,
  notes = '',
  verificationStatus?: VerificationStatus,
  isPublished?: boolean
): Promise<Property> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(id)}/verify`, {
    method: 'PATCH',
    body: JSON.stringify({
      decision,
      notes,
      verificationStatus,
      ...(typeof isPublished === 'boolean' ? { isPublished } : {}),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to verify property.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export interface GenuineStorageStatusInfo {
  tableReady: boolean;
  storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
  totalCount: number;
  pendingCount: number;
  verifiedCount: number;
  rejectedCount: number;
  confirmedAvailableCount: number;
  reason: string | null;
}

export interface DbStatusInfo {
  hasUrl: boolean;
  hasPublishableKey: boolean;
  hasSecretKey: boolean;
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  mode: 'supabase-postgres' | 'local-fallback';
  sessionStore: string;
  reason: string | null;
  genuineProperties?: GenuineStorageStatusInfo;
  preferencesPersistence?: {
    storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
    tablesReady: boolean;
    reason?: string | null;
  };
}

export interface MigrationReportInfo {
  executed: boolean;
  schemaBootstrapped?: boolean;
  reason?: string;
  usersChecked: number;
  usersInserted: number;
  usersSkippedExisting: number;
  ownerProfilesEnsured: number;
  propertiesChecked: number;
  propertiesInserted: number;
  propertiesSkippedExisting: number;
  propertyImagesInserted: number;
  errors: string[];
}

export interface PropertyEnquiryItem {
  id: string;
  propertyId: string;
  propertyName?: string;
  propertyLocality?: string;
  propertyCategory?: string;
  senderUserId: string | null;
  ownerId: string | null;
  senderName: string;
  senderEmail: string;
  senderPhone: string;
  message: string;
  status: 'open' | 'responded' | 'closed';
  createdAt: string;
}

export interface VerificationLogItem {
  id: string;
  propertyId: string;
  actorUserId: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  eventType?: string;
  actionType?: 'csv_import' | 'details_verification' | 'availability_update' | 'edit' | string;
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
  previousPublished?: boolean | null;
  newPublished?: boolean | null;
  notes: string;
  createdAt: string;
}

export const resetDemoPropertiesViaApi = async (
  authFetch: AuthFetchFn
): Promise<Property[]> => {
  const res = await authFetch('/api/properties/reset-demo', {
    method: 'POST',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to reset sample dataset.');
  }
  return sanitizeAndNormalizeProperties(data.properties || []);
};

export const fetchDbStatusFromApi = async (): Promise<DbStatusInfo> => {
  const res = await fetch('/api/db/status', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to check database status.');
  }
  return data as DbStatusInfo;
};

export const fetchMigrationSqlFromApi = async (
  authFetch: AuthFetchFn
): Promise<{
  filename: string;
  sql: string;
  migrations?: Array<{ filename: string; sql: string }>;
}> => {
  const res = await authFetch('/api/admin/db/migration-sql');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load migration SQL.');
  }
  return data as {
    filename: string;
    sql: string;
    migrations?: Array<{ filename: string; sql: string }>;
  };
};

export const triggerDbMigrationFromApi = async (
  authFetch: AuthFetchFn
): Promise<MigrationReportInfo> => {
  const res = await authFetch('/api/admin/db/migrate', { method: 'POST' });
  const data = await res.json();
  if (!res.ok && !data.usersChecked && data.executed === undefined) {
    throw new Error(data.error || 'Failed to run Phase 2 migration.');
  }
  return data as MigrationReportInfo;
};

export const submitPropertyEnquiryViaApi = async (
  authFetch: AuthFetchFn,
  propertyId: string,
  payload: {
    senderName: string;
    senderEmail: string;
    senderPhone?: string;
    message: string;
  }
): Promise<PropertyEnquiryItem> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(propertyId)}/enquiries`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to submit enquiry.');
  }
  return data.enquiry as PropertyEnquiryItem;
};

export const fetchManageableEnquiriesFromApi = async (
  authFetch: AuthFetchFn
): Promise<PropertyEnquiryItem[]> => {
  const res = await authFetch('/api/manage/enquiries');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load property enquiries.');
  }
  return (data.enquiries || []) as PropertyEnquiryItem[];
};

export const fetchMyEnquiriesFromApi = async (
  authFetch: AuthFetchFn
): Promise<PropertyEnquiryItem[]> => {
  const res = await authFetch('/api/enquiries/mine');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load your submitted enquiries.');
  }
  return (data.enquiries || []) as PropertyEnquiryItem[];
};

export const updateEnquiryStatusViaApi = async (
  authFetch: AuthFetchFn,
  enquiryId: string,
  status: 'open' | 'responded' | 'closed'
): Promise<PropertyEnquiryItem> => {
  const res = await authFetch(`/api/enquiries/${encodeURIComponent(enquiryId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update enquiry status.');
  }
  return data.enquiry as PropertyEnquiryItem;
};

export const fetchVerificationLogsFromApi = async (
  authFetch: AuthFetchFn,
  propertyId: string
): Promise<VerificationLogItem[]> => {
  const res = await authFetch(
    `/api/properties/${encodeURIComponent(propertyId)}/verification-logs`
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load verification audit logs.');
  }
  return (data.logs || []) as VerificationLogItem[];
};

export const fetchAdminUsersFromApi = async (authFetch: AuthFetchFn) => {
  const res = await authFetch('/api/admin/users');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load user directory.');
  }
  return data.users as Array<{
    id: string;
    fullName: string;
    email: string;
    role: 'user' | 'owner' | 'admin';
    phone: string;
    persona: string;
    preferredLocality: string;
    organizationOrCollege: string;
    isVerified: boolean;
    createdAt: string;
  }>;
};

export interface UserFeedbackItem {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userPersona?: string;
  propertyId: string | null;
  propertyName?: string | null;
  category:
    | 'general'
    | 'recommendation_accuracy'
    | 'property_data'
    | 'bug_report'
    | 'feature_request'
    | 'community_safety';
  rating: number | null;
  message: string;
  status: 'submitted' | 'in_review' | 'resolved' | 'archived';
  adminNotes: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  submittedAt: string;
  updatedAt: string;
}

export const submitUserFeedbackViaApi = async (
  authFetch: AuthFetchFn,
  payload: {
    category: UserFeedbackItem['category'];
    rating?: number | null;
    propertyId?: string | null;
    message: string;
  }
): Promise<UserFeedbackItem> => {
  const res = await authFetch('/api/feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to submit feedback.');
  }
  return data.feedback as UserFeedbackItem;
};

export const fetchUserFeedbackViaApi = async (
  authFetch: AuthFetchFn
): Promise<UserFeedbackItem[]> => {
  const res = await authFetch('/api/feedback');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load feedback entries.');
  }
  return (data.feedback || []) as UserFeedbackItem[];
};

export const reviewUserFeedbackViaApi = async (
  authFetch: AuthFetchFn,
  feedbackId: string,
  payload: {
    status: UserFeedbackItem['status'];
    adminNotes?: string;
  }
): Promise<UserFeedbackItem> => {
  const res = await authFetch(`/api/feedback/${encodeURIComponent(feedbackId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update feedback status.');
  }
  return data.feedback as UserFeedbackItem;
};

export const updateAdminUserRoleViaApi = async (
  authFetch: AuthFetchFn,
  userId: string,
  role: 'user' | 'owner' | 'admin',
  isVerified?: boolean
) => {
  const res = await authFetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role, isVerified }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update user verification or role.');
  }
  return data.user;
};

// --- Manual Genuine Property Collection & CSV Import Helpers ---

export interface GenuineCsvRowPreviewItem {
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
}

export interface GenuineCsvPreviewResult {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  missingHeaders: string[];
  rows: GenuineCsvRowPreviewItem[];
}

export interface GenuineCsvFailedRowItem {
  rowNumber: number;
  propertyName: string;
  reason: string;
}

export interface GenuineCsvImportResult {
  batchId: string;
  storageMode: 'supabase-postgres' | 'supabase-unavailable' | 'local-fallback';
  preview: GenuineCsvPreviewResult;
  importedProperties: Property[];
  insertedCount: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  invalidCount: number;
  failedCount: number;
  failedRows: GenuineCsvFailedRowItem[];
  auditLogRecorded: boolean;
  warnings: string[];
}

export interface UpdateGenuinePropertyClientPayload {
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

export const downloadGenuineCsvTemplateViaApi = async (
  authFetch: AuthFetchFn
): Promise<void> => {
  const res = await authFetch('/api/admin/genuine-properties/template');
  if (!res.ok) {
    let msg = 'Failed to download CSV template.';
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  const csvText = await res.text();
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'genuine_bengaluru_properties_template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const fetchManageableGenuinePropertiesFromApi = async (
  authFetch: AuthFetchFn
): Promise<{ properties: Property[]; storageStatus: GenuineStorageStatusInfo }> => {
  const res = await authFetch('/api/admin/genuine-properties');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load genuine imported properties.');
  }
  return {
    properties: sanitizeAndNormalizeProperties(data.properties || []),
    storageStatus: data.storageStatus as GenuineStorageStatusInfo,
  };
};

export const previewGenuineCsvViaApi = async (
  authFetch: AuthFetchFn,
  csvText: string
): Promise<GenuineCsvPreviewResult> => {
  const res = await authFetch('/api/admin/genuine-properties/preview-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to validate CSV file.');
  }
  return data.preview as GenuineCsvPreviewResult;
};

export const importGenuineCsvViaApi = async (
  authFetch: AuthFetchFn,
  csvText: string
): Promise<GenuineCsvImportResult> => {
  const res = await authFetch('/api/admin/genuine-properties/import-csv', {
    method: 'POST',
    body: JSON.stringify({ csvText }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to import CSV property rows.');
  }
  const result = data.result as GenuineCsvImportResult;
  return {
    ...result,
    importedProperties: sanitizeAndNormalizeProperties(result.importedProperties || []),
  };
};

export const updateGenuinePropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  payload: UpdateGenuinePropertyClientPayload
): Promise<Property> => {
  const res = await authFetch(`/api/admin/genuine-properties/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update genuine property listing.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export const verifyGenuinePropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  decision: 'approve' | 'reject' | 'changes_requested' | 'pending',
  notes = ''
): Promise<Property> => {
  const res = await authFetch(
    `/api/admin/genuine-properties/${encodeURIComponent(id)}/verify`,
    {
      method: 'PATCH',
      body: JSON.stringify({ decision, notes }),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to verify genuine property details.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export const updateGenuineAvailabilityViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  payload: {
    isCurrentlyAvailable: boolean;
    availabilityConfirmationDate?: string;
    notes?: string;
  }
): Promise<Property> => {
  const res = await authFetch(
    `/api/admin/genuine-properties/${encodeURIComponent(id)}/availability`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update availability confirmation.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

export const fetchGenuineVerificationLogsFromApi = async (
  authFetch: AuthFetchFn,
  id: string
): Promise<VerificationLogItem[]> => {
  const res = await authFetch(
    `/api/admin/genuine-properties/${encodeURIComponent(id)}/logs`
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load genuine verification audit logs.');
  }
  return (data.logs || []) as VerificationLogItem[];
};

export const deleteGenuinePropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string
): Promise<void> => {
  const res = await authFetch(
    `/api/admin/genuine-properties/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to delete genuine listing.');
  }
};

export const syncGenuinePropertiesToSupabaseViaApi = async (
  authFetch: AuthFetchFn
) => {
  const res = await authFetch('/api/admin/genuine-properties/sync', {
    method: 'POST',
  });
  const data = await res.json();
  return data as {
    syncResult: { synced: boolean; upsertedCount: number; reason?: string };
    storageStatus: GenuineStorageStatusInfo;
  };
};

export const addProperty = (newPropData: Omit<Property, 'id' | 'createdAt'>): Property => {
  const current = getStoredProperties();
  const newId = `PROP-BLR-${String(current.length + 1).padStart(3, '0')}`;
  const newProperty: Property = {
    ...newPropData,
    imageUrl: resolvePropertyImageUrl(newPropData.imageUrl, newPropData.category),
    id: newId,
    createdAt: new Date().toISOString(),
    isCustomAdded: true
  };
  const updated = [newProperty, ...current];
  saveProperties(updated);
  return newProperty;
};

export const updateProperty = (updatedProp: Property) => {
  const current = getStoredProperties();
  const sanitized = {
    ...updatedProp,
    imageUrl: resolvePropertyImageUrl(updatedProp.imageUrl, updatedProp.category)
  };
  const next = current.map(p => (p.id === sanitized.id ? sanitized : p));
  saveProperties(next);
};

export const deleteProperty = (id: string) => {
  const current = getStoredProperties();
  const next = current.filter(p => p.id !== id);
  saveProperties(next);
};

export const updateVerificationStatus = (id: string, status: VerificationStatus) => {
  const current = getStoredProperties();
  const next = current.map(p => (p.id === id ? { ...p, verificationStatus: status } : p));
  saveProperties(next);
};

export const resetToDefaultData = (): Property[] => {
  const sanitized = sanitizeAndNormalizeProperties([
    ...INITIAL_PROPERTIES,
    ...ILLUSTRATIVE_DEMO_PROPERTIES,
    ...COMPARATIVE_SAMPLE_PROPERTIES,
  ]).filter(isPubliclyVisibleProperty);
  localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(sanitized));
  window.dispatchEvent(new CustomEvent('properties-updated', { detail: sanitized }));
  return sanitized;
};

// Guest Browser Preferences Storage (authenticated users persist via Supabase API)
export const getStoredPreferences = (): RecommendationPreferences => {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_PREFERENCES;
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    const merged: RecommendationPreferences = {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      weights: {
        ...DEFAULT_PREFERENCES.weights,
        ...(parsed?.weights || {}),
      },
    };
    const safeMax = Math.max(1000, Number(merged.maxBudget) || DEFAULT_PREFERENCES.maxBudget);
    const safeMin = Math.min(safeMax, Math.max(0, Number(merged.minBudget) || 0));
    return {
      ...merged,
      minBudget: safeMin,
      maxBudget: safeMax,
      preferredBhk: merged.preferredBhk || 'Any',
      preferredFurnishing: merged.preferredFurnishing || 'Any',
      strictLocality: merged.strictLocality !== false,
      strictCategory: merged.strictCategory !== false,
      strictBudget: merged.strictBudget !== false,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
};

export const saveStoredPreferences = (prefs: RecommendationPreferences): boolean => {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent('preferences-updated', { detail: prefs }));
    return true;
  } catch (err) {
    console.error('Failed saving preferences', err);
    return false;
  }
};

// Comparison Selection Storage
export const getCompareIds = (): string[] => {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) {
      // Default initial comparison: first two properties
      return ['PROP-BLR-001', 'PROP-BLR-002'];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : ['PROP-BLR-001', 'PROP-BLR-002'];
  } catch {
    return ['PROP-BLR-001', 'PROP-BLR-002'];
  }
};

export const saveCompareIds = (ids: string[]) => {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent('compare-updated', { detail: ids }));
  } catch (err) {
    console.error('Failed saving compare list', err);
  }
};

// --- Startup Demo Upgrade Helpers ---

export const getMarketplaceSampleProperties = (): Property[] => {
  return dedupePropertiesById(
    sanitizeAndNormalizeProperties(MARKETPLACE_EXPANSION_SAMPLE_PROPERTIES)
  ).filter(isPubliclyVisibleProperty);
};

export const getFullMarketplaceFallbackProperties = (): Property[] => {
  return mergePropertyListsWithoutDuplicates(
    getStoredProperties(),
    getMarketplaceSampleProperties()
  );
};

export interface AdminPlatformAnalyticsResponse {
  users: {
    total: number;
    seekers: number;
    providers: number;
    admins: number;
    onboardedSeekers: number;
    providerTypes: Record<string, number>;
  };
  listings: {
    activeCatalogTotal: number;
    publishedCount: number;
    pendingApprovalCount: number;
    sampleCount: number;
    verifiedRealCount: number;
    historicalArchivedCount: number;
    buyCount: number;
    rentCount: number;
    staleCount: number;
    marketplaceBreakdown: Record<string, number>;
  };
  engagement: {
    totalEnquiries: number;
    openEnquiries: number;
    totalFeedbackCount: number;
    reportedListingCount: number;
    openReportsCount: number;
    viewsByPropertyId: Record<string, number>;
  };
}

export const recordPropertyViewViaApi = async (propertyId: string): Promise<void> => {
  if (!propertyId || propertyId.startsWith('HIST-BLR-')) return;
  try {
    await fetch(`/api/properties/${encodeURIComponent(propertyId)}/view`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // Non-blocking view telemetry
  }
};

export const fetchProviderViewCountsFromApi = async (
  authFetch: AuthFetchFn
): Promise<Record<string, number>> => {
  try {
    const res = await authFetch('/api/manage/view-counts');
    if (!res.ok) return {};
    const data = await res.json();
    return (data.viewsById || {}) as Record<string, number>;
  } catch {
    return {};
  }
};

export const reportPropertyViaApi = async (
  authFetch: AuthFetchFn,
  propertyId: string,
  reason: string,
  details: string
): Promise<UserFeedbackItem> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(propertyId)}/report`, {
    method: 'POST',
    body: JSON.stringify({ reason, details }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to submit listing report.');
  }
  return data.report as UserFeedbackItem;
};

export const fetchAdminPlatformAnalyticsFromApi = async (
  authFetch: AuthFetchFn
): Promise<AdminPlatformAnalyticsResponse> => {
  const res = await authFetch('/api/admin/platform-analytics');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load platform analytics.');
  }
  return data as AdminPlatformAnalyticsResponse;
};

