/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Property } from '../types/property.ts';
import type { CurrentMarketBenchmarkRecord } from './currentMarketBenchmark.ts';
import {
  isApprovedPublicProperty,
  isHistoricalDatasetProperty,
} from './propertySource.ts';
import {
  MARKETPLACE_CATEGORIES,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from './marketplaceHelpers.ts';

export interface LocalityIntelligenceSnapshot {
  locality: string;
  activeListingsCount: number;
  rentListingsCount: number;
  buyListingsCount: number;
  medianRentInr: number | null;
  medianBuyPricePerSqFtInr: number | null;
  currentMarketMedianInr: number | null;
  currentMarketListingsCount: number;
  currentMarketFreshnessNote: string | null;
  avgCommunityScore: number | null;
  safetyAvg: number | null;
  walkabilityAvg: number | null;
  metroStationsCount: number;
  nearestMetroKm: number | null;
  availableCategories: string[];
  hasMeasuredData: boolean;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return Math.round(sorted[mid]);
}

export function buildLocalityIntelligenceSnapshot(
  locality: string,
  properties: Property[],
  currentMarketBenchmarks?: CurrentMarketBenchmarkRecord[] | null
): LocalityIntelligenceSnapshot {
  const cleanLocality = locality.trim();
  const matching = properties.filter(
    (p) =>
      isApprovedPublicProperty(p) &&
      !isHistoricalDatasetProperty(p) &&
      p.locality.toLowerCase() === cleanLocality.toLowerCase()
  );

  const rentItems = matching.filter((p) => resolveTransactionType(p) === 'Rent' && p.rent > 0);
  const buyItems = matching.filter(
    (p) => resolveTransactionType(p) === 'Buy' && Number(p.specs?.salePriceInr) > 0
  );

  const medianRentInr = computeMedian(rentItems.map((p) => p.rent));
  const buyPpsfValues = buyItems
    .map((p) => {
      if (Number(p.specs?.pricePerSqFt) > 0) return Number(p.specs!.pricePerSqFt);
      if (Number(p.specs?.salePriceInr) > 0 && p.specs?.areaSqFt > 0) {
        return Math.round(Number(p.specs!.salePriceInr) / p.specs!.areaSqFt);
      }
      return 0;
    })
    .filter((v) => v > 0);
  const medianBuyPricePerSqFtInr = computeMedian(buyPpsfValues);

  const measuredCommunity = matching.filter(
    (p) =>
      p.sourceDetails?.communityDataStatus !== 'unknown' &&
      p.communityBreakdown?.status !== 'unknown' &&
      Number.isFinite(p.communityScore) &&
      p.communityScore > 0
  );

  const avgCommunityScore =
    measuredCommunity.length > 0
      ? Math.round(
          (measuredCommunity.reduce((sum, p) => sum + p.communityScore, 0) /
            measuredCommunity.length) *
            10
        ) / 10
      : null;

  const safetyAvg =
    measuredCommunity.length > 0
      ? Math.round(
          measuredCommunity.reduce(
            (sum, p) => sum + (p.communityBreakdown?.safetyAndLighting || 0),
            0
          ) / measuredCommunity.length
        )
      : null;

  const walkabilityAvg =
    measuredCommunity.length > 0
      ? Math.round(
          measuredCommunity.reduce(
            (sum, p) => sum + (p.communityBreakdown?.walkabilityAndTransit || 0),
            0
          ) / measuredCommunity.length
        )
      : null;

  const metroItems = matching.filter(
    (p) =>
      p.transport?.transportDataStatus !== 'unknown' &&
      p.transport?.metroConnectivity &&
      Number.isFinite(p.transport.distanceToMetroKm) &&
      p.transport.distanceToMetroKm >= 0
  );
  const nearestMetroKm =
    metroItems.length > 0
      ? Math.min(...metroItems.map((p) => p.transport.distanceToMetroKm))
      : null;

  const catSet = new Set<string>();
  for (const p of matching) {
    const mkt = resolveMarketplaceCategory(p);
    if (MARKETPLACE_CATEGORIES.includes(mkt)) {
      catSet.add(mkt);
    }
  }

  const localityBenchmarks = (currentMarketBenchmarks || []).filter(
    (b) => b.locality.toLowerCase() === cleanLocality.toLowerCase()
  );
  const currentMarketMedianInr = computeMedian(
    localityBenchmarks.map((b) => b.medianRentInr).filter((v) => Number.isFinite(v) && v > 0)
  );
  const currentMarketListingsCount = localityBenchmarks.reduce(
    (sum, b) => sum + (Number(b.listingsCount) || 0),
    0
  );
  const latestDate =
    localityBenchmarks.length > 0
      ? localityBenchmarks
          .map((b) => b.asOfDate)
          .sort()
          .slice(-1)[0]
      : null;

  return {
    locality: cleanLocality,
    activeListingsCount: matching.length,
    rentListingsCount: rentItems.length,
    buyListingsCount: buyItems.length,
    medianRentInr,
    medianBuyPricePerSqFtInr,
    currentMarketMedianInr,
    currentMarketListingsCount,
    currentMarketFreshnessNote: latestDate ? `RentWise Snapshot (${latestDate})` : null,
    avgCommunityScore,
    safetyAvg,
    walkabilityAvg,
    metroStationsCount: metroItems.length,
    nearestMetroKm,
    availableCategories: Array.from(catSet),
    hasMeasuredData: matching.length > 0 || localityBenchmarks.length > 0,
  };
}
