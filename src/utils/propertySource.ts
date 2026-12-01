import type {
  Property,
  PropertySourceCategory,
  PropertySourceDetails,
} from '../types/property.ts';

export type VerificationTone = 'sample' | 'verified' | 'pending' | 'rejected';

export const AVAILABILITY_STALE_DAYS = 14;

export interface AvailabilityStatusInfo {
  isApplicable: boolean;
  confirmationDate?: string;
  isCurrentlyAvailable: boolean;
  isStale: boolean;
  daysSinceConfirmed: number | null;
  statusTone: 'confirmed' | 'stale' | 'unconfirmed';
  shortBadgeLabel: string;
  statusLabel: string;
  warningText?: string;
}

export interface PropertySourceInfo {
  isSample: boolean;
  isHistorical: boolean;
  isGenuineManualImport: boolean;
  isVerifiedOwner: boolean;
  isVerifiedListing: boolean;
  communityDataUnknown: boolean;
  sourceCategory: PropertySourceCategory;
  sourceLabel: string;
  sourceName: string;
  verificationTone: VerificationTone;
  badgeLabel: string;
  verificationLabel: string;
  referenceOrReraId?: string;
  sourceUrl?: string;
  datasetDate?: string;
  verificationNotes?: string;
  lastUpdatedAt: string;
  lastVerifiedAt?: string;
  availabilityInfo: AvailabilityStatusInfo;
  consentedContact?: string;
}

export const SOURCE_CATEGORY_LABELS: Record<PropertySourceCategory, string> = {
  sample_dataset: 'Sample Dataset',
  historical_dataset: 'Historical Dataset',
  owner_submitted: 'Owner Submitted',
  agent_submitted: 'Agent Submitted',
  verified_source: 'Verified Source',
};

export function sanitizeProvenanceUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function isSampleProperty(property: Property): boolean {
  return (
    property.isSample === true ||
    property.dataSourceType === 'sample' ||
    property.sourceDetails?.sourceCategory === 'sample_dataset'
  );
}

export function isHistoricalDatasetProperty(property: Property): boolean {
  if (isSampleProperty(property)) return false;
  return (
    property.dataSourceType === 'aggregate' ||
    property.sourceDetails?.sourceCategory === 'historical_dataset' ||
    property.specs?.historicalDataset?.isHistorical === true
  );
}

export function isGenuineImportedProperty(property: Property): boolean {
  if (isSampleProperty(property) || isHistoricalDatasetProperty(property)) return false;
  return (
    Boolean(property.sourceDetails?.isGenuineManualImport) ||
    String(property.id || '').startsWith('GEN-BLR-')
  );
}

export function getGenuineConfigurationLabel(property: Property): string {
  if (property.category === 'Student PG') {
    return property.specs?.pgRoomSharing || property.specs?.occupancyOrType || 'PG Room Sharing';
  }
  if (property.category === 'Residential') {
    return property.specs?.residentialBhk || property.specs?.occupancyOrType || 'Residential Unit';
  }
  return property.specs?.occupancyOrType || 'Commercial Space';
}

export function isApprovedPublicProperty(property: Property): boolean {
  return (
    property.isPublished === true &&
    property.approvalStatus === 'approved' &&
    property.isPrivate !== true
  );
}

export function isVerifiedProperty(property: Property): boolean {
  // Rule: Sample and historical dataset properties are NEVER treated or labeled as real or verified.
  if (isSampleProperty(property) || isHistoricalDatasetProperty(property)) return false;
  return (
    property.approvalStatus === 'approved' &&
    property.isPublished !== false &&
    property.verificationStatus === 'Verified'
  );
}

export function isVerifiedOwnerProperty(property: Property): boolean {
  return isVerifiedProperty(property);
}

export function computeDaysSinceIsoDate(
  dateStr?: string | null,
  referenceDateIso?: string
): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const targetMs = Date.parse(`${trimmed}T00:00:00.000Z`);
  if (!Number.isFinite(targetMs)) return null;

  const refDate = referenceDateIso
    ? referenceDateIso.trim().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const refMs = Date.parse(`${refDate}T00:00:00.000Z`);
  if (!Number.isFinite(refMs)) return null;

  return Math.max(0, Math.floor((refMs - targetMs) / (24 * 60 * 60 * 1000)));
}

export function getAvailabilityStatusInfo(
  property: Property,
  referenceDateIso?: string
): AvailabilityStatusInfo {
  if (isHistoricalDatasetProperty(property)) {
    return {
      isApplicable: true,
      confirmationDate: property.specs?.historicalDataset?.postedOn,
      isCurrentlyAvailable: false,
      isStale: true,
      daysSinceConfirmed: null,
      statusTone: 'unconfirmed',
      shortBadgeLabel: 'Historical (Unavailable)',
      statusLabel: 'Historical April–July 2022 Archive (Unavailable)',
      warningText: 'Historical dataset record — not an active available property.',
    };
  }

  if (!isGenuineImportedProperty(property)) {
    return {
      isApplicable: false,
      isCurrentlyAvailable: property.approvalStatus === 'approved' && property.isPublished !== false,
      isStale: false,
      daysSinceConfirmed: null,
      statusTone: 'confirmed',
      shortBadgeLabel: 'Standard Listing',
      statusLabel: 'Standard Listing',
    };
  }

  const confirmationDate = property.sourceDetails?.availabilityConfirmationDate?.trim() || undefined;
  const daysSinceConfirmed = computeDaysSinceIsoDate(confirmationDate, referenceDateIso);
  const isStale =
    !confirmationDate ||
    daysSinceConfirmed === null ||
    daysSinceConfirmed > AVAILABILITY_STALE_DAYS;
  const confirmedFlag = Boolean(property.sourceDetails?.isCurrentlyAvailable);

  if (!confirmedFlag) {
    return {
      isApplicable: true,
      confirmationDate,
      isCurrentlyAvailable: false,
      isStale,
      daysSinceConfirmed,
      statusTone: isStale ? 'stale' : 'unconfirmed',
      shortBadgeLabel: isStale
        ? 'Availability Unconfirmed · Stale Date'
        : 'Availability Unconfirmed',
      statusLabel: confirmationDate
        ? `Live Availability Unconfirmed (Last checked ${confirmationDate}${daysSinceConfirmed !== null ? `, ${daysSinceConfirmed}d ago` : ''})`
        : 'Live Availability Unconfirmed',
      warningText: confirmationDate
        ? `Details & source may be reviewed independently, but live vacancy is NOT assumed. Last source check: ${confirmationDate}${daysSinceConfirmed !== null ? ` (${daysSinceConfirmed} days ago)` : ''}.`
        : 'Live availability has not been confirmed for this imported listing.',
    };
  }

  if (isStale) {
    return {
      isApplicable: true,
      confirmationDate,
      isCurrentlyAvailable: false,
      isStale: true,
      daysSinceConfirmed,
      statusTone: 'stale',
      shortBadgeLabel:
        daysSinceConfirmed !== null
          ? `Stale Availability (${daysSinceConfirmed}d ago)`
          : 'Stale Availability',
      statusLabel: `Stale Availability Confirmation (${confirmationDate || 'Unknown date'})`,
      warningText: `Availability confirmation from ${confirmationDate || 'unknown date'} is over ${AVAILABILITY_STALE_DAYS} days old${daysSinceConfirmed !== null ? ` (${daysSinceConfirmed} days)` : ''}. Re-confirm vacancy directly before visiting.`,
    };
  }

  return {
    isApplicable: true,
    confirmationDate,
    isCurrentlyAvailable: true,
    isStale: false,
    daysSinceConfirmed,
    statusTone: 'confirmed',
    shortBadgeLabel: `Confirmed Available (${confirmationDate})`,
    statusLabel: `Availability Confirmed on ${confirmationDate}`,
  };
}

export function resolveSourceCategory(property: Property): PropertySourceCategory {
  if (isSampleProperty(property)) {
    return 'sample_dataset';
  }
  if (isHistoricalDatasetProperty(property)) {
    return 'historical_dataset';
  }
  const explicit = property.sourceDetails?.sourceCategory;
  if (
    explicit === 'owner_submitted' ||
    explicit === 'agent_submitted' ||
    explicit === 'verified_source'
  ) {
    return explicit;
  }
  if (property.sourceDetails?.submitterType === 'agent') {
    return 'agent_submitted';
  }
  if (property.sourceDetails?.submitterType === 'verified_partner') {
    return 'verified_source';
  }
  if (property.ownerId) {
    return 'owner_submitted';
  }
  if (property.dataSourceType === 'verified' && property.verificationStatus === 'Verified') {
    return 'verified_source';
  }
  return 'owner_submitted';
}

export function normalizePropertySourceDetails(property: Property): PropertySourceDetails {
  const sourceCategory = resolveSourceCategory(property);
  const lastUpdatedAt =
    property.updatedAt ||
    property.sourceDetails?.lastUpdatedAt ||
    property.createdAt;

  const defaultSourceNames: Record<PropertySourceCategory, string> = {
    sample_dataset: 'CivicRealms Bengaluru Academic Sample Dataset',
    historical_dataset: 'House Rent Prediction Dataset (Bengaluru Subset CSV)',
    owner_submitted: 'Direct Property Owner Submission',
    agent_submitted: 'Authorized Broker / Agent Submission',
    verified_source: 'Verified Bengaluru Property Registry',
  };

  const defaultSubmitterTypes: Record<
    PropertySourceCategory,
    PropertySourceDetails['submitterType']
  > = {
    sample_dataset: 'system_sample',
    historical_dataset: 'historical_dataset',
    owner_submitted: 'owner',
    agent_submitted: 'agent',
    verified_source: 'verified_partner',
  };

  const rawName = property.sourceDetails?.sourceName?.trim();
  const safeUrl = sanitizeProvenanceUrl(property.sourceDetails?.sourceUrl);
  const refId = property.sourceDetails?.referenceOrReraId?.trim() || undefined;
  const datasetDate =
    property.sourceDetails?.datasetDate?.trim() ||
    property.specs?.historicalDataset?.postedOn ||
    undefined;
  const communityDataStatus =
    property.sourceDetails?.communityDataStatus ||
    property.specs?.historicalDataset?.communityDataStatus ||
    property.communityBreakdown?.status;
  const notes = property.sourceDetails?.verificationNotes?.trim() || undefined;
  const isGenuineManual =
    Boolean(property.sourceDetails?.isGenuineManualImport) ||
    String(property.id || '').startsWith('GEN-BLR-');
  const availabilityConfirmationDate =
    property.sourceDetails?.availabilityConfirmationDate?.trim() || undefined;
  const contactConsent = Boolean(property.sourceDetails?.contactConsent);
  const contactInfo =
    contactConsent && property.sourceDetails?.contactInfo?.trim()
      ? property.sourceDetails.contactInfo.trim()
      : undefined;

  return {
    sourceCategory,
    sourceName: rawName || defaultSourceNames[sourceCategory],
    submitterType:
      sourceCategory === 'sample_dataset'
        ? 'system_sample'
        : sourceCategory === 'historical_dataset'
          ? 'historical_dataset'
          : property.sourceDetails?.submitterType || defaultSubmitterTypes[sourceCategory],
    ...(refId ? { referenceOrReraId: refId } : {}),
    ...(safeUrl ? { sourceUrl: safeUrl } : {}),
    ...(datasetDate ? { datasetDate } : {}),
    ...(communityDataStatus ? { communityDataStatus } : {}),
    ...(notes ? { verificationNotes: notes } : {}),
    ...(sourceCategory !== 'sample_dataset' &&
    sourceCategory !== 'historical_dataset' &&
    property.sourceDetails?.lastVerifiedAt
      ? { lastVerifiedAt: property.sourceDetails.lastVerifiedAt }
      : {}),
    ...(isGenuineManual ? { isGenuineManualImport: true } : {}),
    ...(availabilityConfirmationDate ? { availabilityConfirmationDate } : {}),
    ...(isGenuineManual
      ? { isCurrentlyAvailable: Boolean(property.sourceDetails?.isCurrentlyAvailable) }
      : {}),
    ...(property.sourceDetails?.availabilityConfirmedAt
      ? { availabilityConfirmedAt: property.sourceDetails.availabilityConfirmedAt }
      : {}),
    ...(isGenuineManual ? { contactConsent } : {}),
    ...(contactInfo ? { contactInfo } : {}),
    ...(property.sourceDetails?.csvBatchId ? { csvBatchId: property.sourceDetails.csvBatchId } : {}),
    lastUpdatedAt,
  };
}

export function getPropertySourceInfo(property: Property): PropertySourceInfo {
  const details = normalizePropertySourceDetails(property);
  const sourceCategory = details.sourceCategory;
  const sourceLabel = SOURCE_CATEGORY_LABELS[sourceCategory];
  const lastUpdatedAt = details.lastUpdatedAt || property.updatedAt || property.createdAt;
  const communityDataUnknown =
    details.communityDataStatus === 'unknown' ||
    property.specs?.historicalDataset?.communityDataStatus === 'unknown' ||
    property.communityBreakdown?.status === 'unknown';
  const isGenuineManualImport = isGenuineImportedProperty(property);
  const availabilityInfo = getAvailabilityStatusInfo(property);
  const consentedContact =
    details.contactConsent && details.contactInfo ? details.contactInfo : undefined;

  if (sourceCategory === 'sample_dataset') {
    const isPendingSample =
      property.approvalStatus === 'pending' ||
      property.verificationStatus === 'Pending Audit';
    return {
      isSample: true,
      isHistorical: false,
      isGenuineManualImport: false,
      isVerifiedOwner: false,
      isVerifiedListing: false,
      communityDataUnknown,
      sourceCategory,
      sourceLabel,
      sourceName: details.sourceName,
      verificationTone: 'sample',
      badgeLabel: isPendingSample ? 'Sample (Pending)' : 'Sample',
      verificationLabel: isPendingSample
        ? 'Sample Dataset (Pending Audit)'
        : 'Sample Dataset',
      referenceOrReraId: details.referenceOrReraId,
      sourceUrl: details.sourceUrl,
      datasetDate: details.datasetDate,
      verificationNotes: details.verificationNotes,
      lastUpdatedAt,
      availabilityInfo,
    };
  }

  if (sourceCategory === 'historical_dataset') {
    return {
      isSample: false,
      isHistorical: true,
      isGenuineManualImport: false,
      isVerifiedOwner: false,
      isVerifiedListing: false,
      communityDataUnknown: true,
      sourceCategory,
      sourceLabel,
      sourceName: details.sourceName,
      verificationTone: 'pending',
      badgeLabel: 'Historical (Unavailable)',
      verificationLabel: 'Historical Dataset Listing (Not Currently Available / Unverified)',
      referenceOrReraId: details.referenceOrReraId,
      sourceUrl: details.sourceUrl,
      datasetDate: details.datasetDate,
      verificationNotes: details.verificationNotes,
      lastUpdatedAt,
      availabilityInfo,
    };
  }

  if (isVerifiedProperty(property)) {
    return {
      isSample: false,
      isHistorical: false,
      isGenuineManualImport,
      isVerifiedOwner: true,
      isVerifiedListing: true,
      communityDataUnknown,
      sourceCategory,
      sourceLabel,
      sourceName: details.sourceName,
      verificationTone: 'verified',
      badgeLabel: isGenuineManualImport ? 'Verified Details' : 'Verified',
      verificationLabel: isGenuineManualImport
        ? 'Verified Details & Source (Availability Tracked Separately)'
        : 'Verified Listing',
      referenceOrReraId: details.referenceOrReraId,
      sourceUrl: details.sourceUrl,
      datasetDate: details.datasetDate,
      verificationNotes: details.verificationNotes,
      lastUpdatedAt,
      lastVerifiedAt: details.lastVerifiedAt,
      availabilityInfo,
      consentedContact,
    };
  }

  if (property.approvalStatus === 'rejected' || property.verificationStatus === 'Rejected') {
    return {
      isSample: false,
      isHistorical: false,
      isGenuineManualImport,
      isVerifiedOwner: false,
      isVerifiedListing: false,
      communityDataUnknown,
      sourceCategory,
      sourceLabel,
      sourceName: details.sourceName,
      verificationTone: 'rejected',
      badgeLabel: 'Rejected',
      verificationLabel: 'Rejected Listing',
      referenceOrReraId: details.referenceOrReraId,
      sourceUrl: details.sourceUrl,
      datasetDate: details.datasetDate,
      verificationNotes: details.verificationNotes,
      lastUpdatedAt,
      availabilityInfo,
      consentedContact,
    };
  }

  const isChangesRequested = property.approvalStatus === 'changes_requested';
  return {
    isSample: false,
    isHistorical: false,
    isGenuineManualImport,
    isVerifiedOwner: false,
    isVerifiedListing: false,
    communityDataUnknown,
    sourceCategory,
    sourceLabel,
    sourceName: details.sourceName,
    verificationTone: 'pending',
    badgeLabel: isChangesRequested ? 'Changes Requested' : 'Pending Audit',
    verificationLabel: isChangesRequested ? 'Changes Requested' : 'Pending Audit',
    referenceOrReraId: details.referenceOrReraId,
    sourceUrl: details.sourceUrl,
    datasetDate: details.datasetDate,
    verificationNotes: details.verificationNotes,
    lastUpdatedAt,
    availabilityInfo,
    consentedContact,
  };
}

export function getDatasetCounts(properties: Property[]) {
  let sampleCount = 0;
  let historicalDatasetCount = 0;
  let verifiedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let ownerSubmittedCount = 0;
  let agentSubmittedCount = 0;
  let verifiedSourceCount = 0;
  let genuineImportedCount = 0;

  for (const prop of properties) {
    const info = getPropertySourceInfo(prop);
    if (info.isGenuineManualImport) {
      genuineImportedCount += 1;
    }
    if (info.sourceCategory === 'sample_dataset') {
      sampleCount += 1;
    } else if (info.sourceCategory === 'historical_dataset') {
      historicalDatasetCount += 1;
    } else if (info.sourceCategory === 'owner_submitted') {
      ownerSubmittedCount += 1;
    } else if (info.sourceCategory === 'agent_submitted') {
      agentSubmittedCount += 1;
    } else if (info.sourceCategory === 'verified_source') {
      verifiedSourceCount += 1;
    }

    if (info.verificationTone === 'verified') {
      verifiedCount += 1;
    } else if (info.verificationTone === 'pending') {
      pendingCount += 1;
    } else if (info.verificationTone === 'rejected') {
      rejectedCount += 1;
    }
  }

  return {
    totalCount: properties.length,
    sampleCount,
    historicalDatasetCount,
    genuineImportedCount,
    verifiedCount,
    pendingCount,
    rejectedCount,
    ownerSubmittedCount,
    agentSubmittedCount,
    verifiedSourceCount,
  };
}
