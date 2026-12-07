import type { Property } from '../types/property.ts';
import { getPropertySourceInfo } from './propertySource.ts';

export type AdminModerationStatusFilter =
  | 'all'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'unpublished';

export type AdminModerationSourceFilter =
  | 'all'
  | 'provider'
  | 'sample'
  | 'historical';

export interface AdminModerationClassification {
  isHistorical: boolean;
  isSample: boolean;
  isProviderListing: boolean;
  isEligibleForModeration: boolean;
  isAwaitingReview: boolean;
  isApproved: boolean;
  isRejected: boolean;
  isPublishedPublicly: boolean;
  canApprove: boolean;
  canReject: boolean;
  canTogglePublication: boolean;
  rejectionReason: string | null;
}

export interface AdminModerationCounts {
  allCount: number;
  providerTotalCount: number;
  providerPendingCount: number;
  pendingReviewCount: number;
  approvedCount: number;
  rejectedCount: number;
  publishedCount: number;
  unpublishedNonHistoricalCount: number;
  unpublishedCount: number;
  sampleCount: number;
  historicalCount: number;
  verifiedCount: number;
}

export function classifyModerationProperty(prop: Property): AdminModerationClassification {
  const info = getPropertySourceInfo(prop);
  const isHistorical = info.isHistorical;
  const isSample = info.isSample;
  const isProviderListing = !isHistorical && !isSample;
  const isEligibleForModeration = !isHistorical;

  const isRejected =
    !isHistorical &&
    (prop.approvalStatus === 'rejected' || prop.verificationStatus === 'Rejected');

  const isApproved = !isHistorical && prop.approvalStatus === 'approved' && !isRejected;

  const isAwaitingReview =
    !isHistorical &&
    (prop.approvalStatus === 'pending' || prop.approvalStatus === 'changes_requested');

  const isPublishedPublicly =
    isApproved && prop.isPublished === true && prop.isPrivate !== true;

  const canApprove = isEligibleForModeration && prop.approvalStatus !== 'approved';
  const canReject = isEligibleForModeration && !isRejected;
  const canTogglePublication = isEligibleForModeration && isApproved && prop.isPrivate !== true;

  const rejectionReason =
    isRejected && prop.sourceDetails?.verificationNotes?.trim()
      ? prop.sourceDetails.verificationNotes.trim()
      : null;

  return {
    isHistorical,
    isSample,
    isProviderListing,
    isEligibleForModeration,
    isAwaitingReview,
    isApproved,
    isRejected,
    isPublishedPublicly,
    canApprove,
    canReject,
    canTogglePublication,
    rejectionReason,
  };
}

export function matchesAdminModerationFilters(
  prop: Property,
  statusFilter: AdminModerationStatusFilter,
  sourceFilter: AdminModerationSourceFilter = 'all',
  searchQuery = ''
): boolean {
  const c = classifyModerationProperty(prop);

  if (sourceFilter === 'provider' && !c.isProviderListing) return false;
  if (sourceFilter === 'sample' && !c.isSample) return false;
  if (sourceFilter === 'historical' && !c.isHistorical) return false;

  if (statusFilter === 'pending' && !c.isAwaitingReview) return false;
  if (statusFilter === 'approved' && !c.isApproved) return false;
  if (statusFilter === 'rejected' && !c.isRejected) return false;
  if (statusFilter === 'published' && !c.isPublishedPublicly) return false;
  if (statusFilter === 'unpublished' && c.isPublishedPublicly) return false;

  const q = searchQuery.trim().toLowerCase();
  if (q) {
    const haystack = [
      prop.id,
      prop.name,
      prop.locality,
      prop.category,
      prop.sourceDetails?.sourceName || '',
      prop.sourceDetails?.verificationNotes || '',
    ]
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  return true;
}

export function computeAdminModerationCounts(properties: Property[]): AdminModerationCounts {
  let providerTotalCount = 0;
  let providerPendingCount = 0;
  let pendingReviewCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let publishedCount = 0;
  let unpublishedNonHistoricalCount = 0;
  let unpublishedCount = 0;
  let sampleCount = 0;
  let historicalCount = 0;
  let verifiedCount = 0;

  for (const prop of properties) {
    const c = classifyModerationProperty(prop);
    const info = getPropertySourceInfo(prop);

    if (c.isHistorical) {
      historicalCount += 1;
      unpublishedCount += 1;
      continue;
    }

    if (c.isSample) sampleCount += 1;
    if (c.isProviderListing) providerTotalCount += 1;
    if (c.isProviderListing && c.isAwaitingReview) providerPendingCount += 1;
    if (c.isAwaitingReview) pendingReviewCount += 1;
    if (c.isApproved) approvedCount += 1;
    if (c.isRejected) rejectedCount += 1;
    if (c.isPublishedPublicly) {
      publishedCount += 1;
    } else {
      unpublishedNonHistoricalCount += 1;
      unpublishedCount += 1;
    }
    if (info.isVerifiedListing) {
      verifiedCount += 1;
    }
  }

  return {
    allCount: properties.length,
    providerTotalCount,
    providerPendingCount,
    pendingReviewCount,
    approvedCount,
    rejectedCount,
    publishedCount,
    unpublishedNonHistoricalCount,
    unpublishedCount,
    sampleCount,
    historicalCount,
    verifiedCount,
  };
}

export function sortPropertiesForAdminModeration(properties: Property[]): Property[] {
  const priorityOf = (prop: Property): number => {
    const c = classifyModerationProperty(prop);
    if (c.isProviderListing && c.isAwaitingReview) return 0;
    if (c.isSample && c.isAwaitingReview) return 1;
    if (c.isProviderListing && c.isRejected) return 2;
    if (c.isProviderListing && c.isApproved) return 3;
    if (c.isSample && c.isRejected) return 4;
    if (c.isSample) return 5;
    return 6;
  };

  return [...properties].sort((a, b) => {
    const pa = priorityOf(a);
    const pb = priorityOf(b);
    if (pa !== pb) return pa - pb;

    const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return a.id.localeCompare(b.id);
  });
}
