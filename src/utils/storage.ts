import { Property, RecommendationPreferences, VerificationStatus } from '../types/property';
import { INITIAL_PROPERTIES } from '../data/initialProperties';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../data/illustrativeDemoProperties';
import { resolvePropertyImageUrl } from './imageUtils';
import {
  isApprovedPublicProperty,
  normalizePropertySourceDetails,
} from './propertySource';

const PROPERTIES_STORAGE_KEY = 'creds_bengaluru_properties_v2';
const LEGACY_STORAGE_KEY = 'creds_bengaluru_properties_v1';
const PREFERENCES_STORAGE_KEY = 'creds_user_preferences_v1';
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
    const isSample =
      typeof p.isSample === 'boolean'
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

export const getStoredProperties = (): Property[] => {
  try {
    let raw = localStorage.getItem(PROPERTIES_STORAGE_KEY);
    if (!raw) {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        raw = legacyRaw;
      }
    }

    const defaultCatalog = [...INITIAL_PROPERTIES, ...ILLUSTRATIVE_DEMO_PROPERTIES];

    if (!raw) {
      const seeded = sanitizeAndNormalizeProperties(defaultCatalog);
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(seeded));
      return seeded.filter(isPubliclyVisibleProperty);
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = sanitizeAndNormalizeProperties(defaultCatalog);
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(seeded));
      return seeded.filter(isPubliclyVisibleProperty);
    }

    const sanitized = sanitizeAndNormalizeProperties(parsed);
    localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(sanitized));
    return sanitized.filter(isPubliclyVisibleProperty);
  } catch (err) {
    console.error('Failed reading properties from storage', err);
    return sanitizeAndNormalizeProperties([
      ...INITIAL_PROPERTIES,
      ...ILLUSTRATIVE_DEMO_PROPERTIES,
    ]).filter(isPubliclyVisibleProperty);
  }
};

export const saveProperties = (properties: Property[]) => {
  try {
    const normalized = sanitizeAndNormalizeProperties(properties);
    const publicOnly = normalized.filter(isPubliclyVisibleProperty);
    localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(publicOnly));
    window.dispatchEvent(new CustomEvent('properties-updated', { detail: publicOnly }));
  } catch (err) {
    console.error('Failed saving properties to storage', err);
  }
};

// --- Backend API Integration Helpers (Phase 2) ---

export type AuthFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export const fetchPublicPropertiesFromApi = async (): Promise<Property[]> => {
  const res = await fetch('/api/properties', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load published properties.');
  }
  const normalized = sanitizeAndNormalizeProperties(data.properties || []);
  saveProperties(normalized);
  return normalized;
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

export interface HistoricalInsightsResponse {
  records: HistoricalRentalRecord[];
  totalCount: number;
  source: 'supabase-postgres' | 'local-csv-fallback';
  notice: string;
}

export const fetchHistoricalInsightsFromApi = async (): Promise<HistoricalInsightsResponse> => {
  const res = await fetch('/api/historical-insights', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load historical Bengaluru rental dataset.');
  }
  return data as HistoricalInsightsResponse;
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

export const verifyPropertyViaApi = async (
  authFetch: AuthFetchFn,
  id: string,
  decision: 'approve' | 'reject' | 'changes_requested' | 'pending',
  notes = '',
  verificationStatus?: VerificationStatus
): Promise<Property> => {
  const res = await authFetch(`/api/properties/${encodeURIComponent(id)}/verify`, {
    method: 'PATCH',
    body: JSON.stringify({ decision, notes, verificationStatus }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to verify property.');
  }
  return sanitizeAndNormalizeProperties([data.property])[0];
};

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
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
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
): Promise<{ filename: string; sql: string }> => {
  const res = await authFetch('/api/admin/db/migration-sql');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load migration SQL.');
  }
  return data as { filename: string; sql: string };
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
  ]).filter(isPubliclyVisibleProperty);
  localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(sanitized));
  window.dispatchEvent(new CustomEvent('properties-updated', { detail: sanitized }));
  return sanitized;
};

// Preferences Storage
export const getStoredPreferences = (): RecommendationPreferences => {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const merged: RecommendationPreferences = {
      ...DEFAULT_PREFERENCES,
      ...JSON.parse(raw),
      weights: {
        ...DEFAULT_PREFERENCES.weights,
        ...(JSON.parse(raw)?.weights || {}),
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
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
};

export const saveStoredPreferences = (prefs: RecommendationPreferences) => {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent('preferences-updated', { detail: prefs }));
  } catch (err) {
    console.error('Failed saving preferences', err);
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
