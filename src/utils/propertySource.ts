import type {
  Property,
  PropertySourceCategory,
  PropertySourceDetails,
} from '../types/property.ts';

export type VerificationTone = 'sample' | 'verified' | 'pending' | 'rejected';

export interface PropertySourceInfo {
  isSample: boolean;
  isHistorical: boolean;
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

  if (sourceCategory === 'sample_dataset') {
    const isPendingSample =
      property.approvalStatus === 'pending' ||
      property.verificationStatus === 'Pending Audit';
    return {
      isSample: true,
      isHistorical: false,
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
    };
  }

  if (sourceCategory === 'historical_dataset') {
    return {
      isSample: false,
      isHistorical: true,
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
    };
  }

  if (isVerifiedProperty(property)) {
    return {
      isSample: false,
      isHistorical: false,
      isVerifiedOwner: true,
      isVerifiedListing: true,
      communityDataUnknown,
      sourceCategory,
      sourceLabel,
      sourceName: details.sourceName,
      verificationTone: 'verified',
      badgeLabel: 'Verified',
      verificationLabel: 'Verified Listing',
      referenceOrReraId: details.referenceOrReraId,
      sourceUrl: details.sourceUrl,
      datasetDate: details.datasetDate,
      verificationNotes: details.verificationNotes,
      lastUpdatedAt,
      lastVerifiedAt: details.lastVerifiedAt,
    };
  }

  if (property.approvalStatus === 'rejected' || property.verificationStatus === 'Rejected') {
    return {
      isSample: false,
      isHistorical: false,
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
    };
  }

  const isChangesRequested = property.approvalStatus === 'changes_requested';
  return {
    isSample: false,
    isHistorical: false,
    isVerifiedOwner: false,
    isVerifiedListing: false,
    communityDataUnknown,
    sourceCategory,
    sourceLabel,
    sourceName: details.sourceName,
    verificationTone: 'pending',
    badgeLabel: isChangesRequested ? 'Changes Requested' : 'Pending Verification',
    verificationLabel: isChangesRequested ? 'Changes Requested' : 'Pending Verification',
    referenceOrReraId: details.referenceOrReraId,
    sourceUrl: details.sourceUrl,
    datasetDate: details.datasetDate,
    verificationNotes: details.verificationNotes,
    lastUpdatedAt,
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

  for (const prop of properties) {
    const info = getPropertySourceInfo(prop);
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
    verifiedCount,
    pendingCount,
    rejectedCount,
    ownerSubmittedCount,
    agentSubmittedCount,
    verifiedSourceCount,
  };
}
