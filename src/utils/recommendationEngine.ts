import type {
  HybridMlValuation,
  PreferredBhkOption,
  PreferredFurnishingOption,
  Property,
  RecommendationPreferences,
  RecommendationResult,
  ScoreSubFactor,
} from '../types/property.ts';
import type { RentPredictionResult } from './mlRentModel.ts';
import {
  buildPropertyCurrentMarketBenchmark,
  type CurrentMarketBenchmarkRecord,
} from './currentMarketBenchmark.ts';
import {
  getPropertySourceInfo,
  isApprovedPublicProperty,
  isHistoricalDatasetProperty,
} from './propertySource.ts';
import {
  amenityMatchesTerm,
  arePropertyAmenitiesUnknown,
  normalizePropertyCategory,
  propertyMatchesLocality,
} from './amenities.ts';

/**
 * Multi-Criteria Decision Analysis (MCDA) Rule-Based Recommendation Engine
 *
 * Implements a strict-eligibility + normalized Simple Additive Weighting (SAW) model:
 * - Strict eligibility filters enforce maxBudget, Residential BHK, Furnishing, and minCommunityScore
 * - Unknown / unavailable metrics are NEVER treated as genuine zero measurements and are
 *   excluded from weighted scoring (weights re-normalize across evaluated factors only)
 * - Illustrative sample community scores are explicitly distinguished from verified data
 */
export const DEFAULT_MCDA_WEIGHTS = {
  budget: 30,
  location: 25,
  amenities: 20,
  transport: 15,
  community: 10,
} as const;

export const NEARBY_OVER_BUDGET_MULTIPLIER = 1.5;

export const OVER_BUDGET_ALTERNATIVES_NOTICE =
  'No properties currently match your budget. Here are nearby alternatives, clearly labelled as over budget.';

type WeightKey = keyof typeof DEFAULT_MCDA_WEIGHTS;

/**
 * Hamilton / Largest-Remainder apportionment in tenths (0.1 units).
 * Guarantees that 1-decimal-place values sum exactly to targetTotalTenths / 10.
 */
function apportionTenths(exactTenths: number[], targetTotalTenths: number): number[] {
  const sanitized = exactTenths.map((v) =>
    Number.isFinite(v) && v > 0 ? Math.round(v * 1e6) / 1e6 : 0
  );
  const floors = sanitized.map((v) => Math.floor(v));
  const floorSum = floors.reduce((acc, v) => acc + v, 0);
  let remaining = targetTotalTenths - floorSum;

  const result = [...floors];
  if (remaining > 0) {
    const indexedRemainders = sanitized
      .map((v, idx) => ({ idx, rem: v - floors[idx] }))
      .sort((a, b) => b.rem - a.rem || a.idx - b.idx);

    for (let i = 0; i < indexedRemainders.length && remaining > 0; i++) {
      result[indexedRemainders[i].idx] += 1;
      remaining -= 1;
    }
  } else if (remaining < 0) {
    const indexedRemainders = sanitized
      .map((v, idx) => ({ idx, rem: v - floors[idx] }))
      .sort((a, b) => a.rem - b.rem || a.idx - b.idx);

    for (let i = 0; i < indexedRemainders.length && remaining < 0; i++) {
      if (result[indexedRemainders[i].idx] > 0) {
        result[indexedRemainders[i].idx] -= 1;
        remaining += 1;
      }
    }
  }

  return result.map((t) => t / 10);
}

export interface NormalizedMcdaWeights {
  ratios: Record<WeightKey, number>;
  percentages: Record<WeightKey, number>;
  rawTotal: number;
}

export const normalizeMcdaWeights = (
  weights?: Partial<RecommendationPreferences['weights']> | null,
  availableMask?: Partial<Record<WeightKey, boolean>>
): NormalizedMcdaWeights => {
  const keys: WeightKey[] = ['budget', 'location', 'amenities', 'transport', 'community'];
  const isAvailable = (k: WeightKey) => (availableMask ? availableMask[k] !== false : true);

  const cleanRaw = keys.map((k) => {
    if (!isAvailable(k)) return 0;
    const val = Number(weights?.[k]);
    return Number.isFinite(val) && val > 0 ? val : 0;
  });

  let rawTotal = cleanRaw.reduce((acc, v) => acc + v, 0);
  let effectiveRaw = cleanRaw;

  if (rawTotal <= 0) {
    effectiveRaw = keys.map((k) => (isAvailable(k) ? DEFAULT_MCDA_WEIGHTS[k] : 0));
    rawTotal = effectiveRaw.reduce((acc, v) => acc + v, 0);
  }

  if (rawTotal <= 0) {
    return {
      ratios: { budget: 0, location: 0, amenities: 0, transport: 0, community: 0 },
      percentages: { budget: 0, location: 0, amenities: 0, transport: 0, community: 0 },
      rawTotal: 0,
    };
  }

  const ratioArr = effectiveRaw.map((v) => v / rawTotal);
  const percentageArr = apportionTenths(
    ratioArr.map((r) => r * 1000),
    1000
  );

  return {
    ratios: {
      budget: ratioArr[0],
      location: ratioArr[1],
      amenities: ratioArr[2],
      transport: ratioArr[3],
      community: ratioArr[4],
    },
    percentages: {
      budget: percentageArr[0],
      location: percentageArr[1],
      amenities: percentageArr[2],
      transport: percentageArr[3],
      community: percentageArr[4],
    },
    rawTotal,
  };
};

export function extractPropertyBhk(property: Property): number | null {
  if (property.category !== 'Residential' || property.specs?.pgRoomSharing) {
    return null;
  }
  const historicalBhk = property.specs?.historicalDataset?.bhk;
  if (typeof historicalBhk === 'number' && Number.isFinite(historicalBhk) && historicalBhk > 0) {
    return Math.round(historicalBhk);
  }
  const sources = [
    property.specs?.residentialBhk || '',
    property.specs?.occupancyOrType || '',
    property.name || '',
  ];
  for (const text of sources) {
    const match = text.match(/(\d+)\s*BHK/i);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (/\b1\s*RK\b/i.test(text)) {
      return 1;
    }
  }
  return null;
}

export function normalizePropertyFurnishing(
  furnishing?: string | null
): PreferredFurnishingOption {
  const raw = (furnishing || '').trim().toLowerCase();
  if (!raw) return 'Any';
  if (raw.includes('semi')) return 'Semi-Furnished';
  if (raw.includes('unfurnished')) return 'Unfurnished';
  if (raw.includes('furnished') || raw.includes('plug & play')) return 'Furnished';
  return 'Any';
}

export function matchesBhkPreference(
  property: Property,
  preferredBhk: PreferredBhkOption = 'Any'
): boolean {
  if (!preferredBhk || preferredBhk === 'Any') return true;
  if (property.category !== 'Residential') return false;
  const bhk = extractPropertyBhk(property);
  if (bhk === null) return false;
  if (preferredBhk === '1 BHK') return bhk === 1;
  if (preferredBhk === '2 BHK') return bhk === 2;
  if (preferredBhk === '3 BHK') return bhk === 3;
  if (preferredBhk === '3+ BHK') return bhk >= 3;
  return true;
}

export function matchesFurnishingPreference(
  property: Property,
  preferredFurnishing: PreferredFurnishingOption = 'Any'
): boolean {
  if (!preferredFurnishing || preferredFurnishing === 'Any') return true;
  return normalizePropertyFurnishing(property.specs?.furnishing) === preferredFurnishing;
}

export function getPropertyUnknownFlags(property: Property) {
  const isHistorical = isHistoricalDatasetProperty(property);
  const historicalMeta = property.specs?.historicalDataset;

  const budgetUnknown = !Number.isFinite(property.rent) || property.rent <= 0;

  const hasValidCoords =
    Array.isArray(property.coordinates) &&
    property.coordinates.length >= 2 &&
    Number.isFinite(property.coordinates[0]) &&
    Number.isFinite(property.coordinates[1]) &&
    !(property.coordinates[0] === 0 && property.coordinates[1] === 0);

  const locationUnknown =
    isHistorical ||
    historicalMeta?.coordinatesAvailable === false ||
    !hasValidCoords ||
    !Number.isFinite(property.distance) ||
    property.distance < 0;

  const amenitiesUnknown = arePropertyAmenitiesUnknown(property);

  const transportUnknown =
    isHistorical ||
    !property.transport ||
    property.transport.transportDataStatus === 'unknown' ||
    (property.transport.metroConnectivity &&
      (!Number.isFinite(property.transport.distanceToMetroKm) ||
        property.transport.distanceToMetroKm < 0));

  const communityUnknown =
    isHistorical ||
    property.sourceDetails?.communityDataStatus === 'unknown' ||
    historicalMeta?.communityDataStatus === 'unknown' ||
    property.communityBreakdown?.status === 'unknown' ||
    !Number.isFinite(property.communityScore) ||
    property.communityScore <= 0;

  const depositUnknown =
    isHistorical ||
    historicalMeta?.depositAvailable === false ||
    !Number.isFinite(property.deposit) ||
    property.deposit < 0;

  return {
    isHistorical,
    budgetUnknown,
    locationUnknown,
    amenitiesUnknown,
    transportUnknown,
    communityUnknown,
    depositUnknown,
  };
}

export const computeHybridMlValuation = (
  property: Property,
  mlPrediction?: RentPredictionResult | null
): HybridMlValuation | undefined => {
  if (!mlPrediction || isHistoricalDatasetProperty(property)) {
    return undefined;
  }

  const actualRent =
    Number.isFinite(property.rent) && property.rent > 0 ? Math.round(property.rent) : null;
  const predictedRent = Math.max(1, mlPrediction.predictedRent);
  const low = mlPrediction.predictionInterval.low;
  const high = mlPrediction.predictionInterval.high;

  let priceFairnessScore = 75;
  if (actualRent !== null) {
    if (actualRent <= predictedRent) {
      const discountRatio = (predictedRent - actualRent) / predictedRent;
      priceFairnessScore = Math.min(100, Math.round(88 + discountRatio * 40));
    } else if (actualRent <= high) {
      const span = Math.max(1, high - predictedRent);
      const posRatio = (high - actualRent) / span;
      priceFairnessScore = Math.round(74 + posRatio * 14);
    } else {
      const excessRatio = (actualRent - high) / predictedRent;
      priceFairnessScore = Math.max(20, Math.round(74 - excessRatio * 55));
    }
  }

  // Only Residential properties receive a small bounded ML price-fairness adjustment (±2.5 pts max);
  // Student PG and Commercial listings stay at 0 pts so residential ML weights never distort other domains.
  const isDirectResidential = mlPrediction.domainApplicability === 'direct_residential';
  const rawAdj = isDirectResidential ? (priceFairnessScore - 75) / 10 : 0;
  const hybridAdjustmentPoints = isDirectResidential
    ? Math.max(-2.5, Math.min(2.5, Math.round(rawAdj * 10) / 10))
    : 0;

  const explanation =
    actualRent !== null
      ? isDirectResidential
        ? `Random Forest (2022 Bengaluru baseline) estimates ₹${predictedRent.toLocaleString('en-IN')}/mo (P10–P90: ₹${low.toLocaleString('en-IN')}–₹${high.toLocaleString('en-IN')}). Asking rent ₹${actualRent.toLocaleString('en-IN')}/mo scores ${priceFairnessScore}/100 price fairness (${hybridAdjustmentPoints >= 0 ? '+' : ''}${hybridAdjustmentPoints.toFixed(1)} hybrid pts).`
        : `Residential size-baseline estimates ₹${predictedRent.toLocaleString('en-IN')}/mo (reference only; 0 hybrid pts applied because this is a ${property.category} listing).`
      : `Random Forest baseline estimates ₹${predictedRent.toLocaleString('en-IN')}/mo (asking rent unavailable).`;

  return {
    predictedRent,
    intervalLow: low,
    intervalHigh: high,
    actualRent,
    differenceAmount: mlPrediction.differenceAmount,
    differencePercent: mlPrediction.differencePercent,
    valuationStatus: mlPrediction.valuationStatus,
    valuationLabel: mlPrediction.valuationLabel,
    domainApplicability: mlPrediction.domainApplicability,
    domainNote: mlPrediction.domainNote,
    priceFairnessScore,
    hybridAdjustmentPoints,
    explanation,
    modelName: mlPrediction.modelName,
    modelR2: mlPrediction.modelMetrics.r2Score,
    modelMaeInr: mlPrediction.modelMetrics.maeInr,
  };
};

export const calculatePropertySuitability = (
  property: Property,
  prefs: RecommendationPreferences,
  mlPrediction?: RentPredictionResult | null,
  currentMarketBenchmarks?: CurrentMarketBenchmarkRecord[] | null
): RecommendationResult => {
  const safeMaxBudget = Math.max(
    1,
    Number.isFinite(prefs.maxBudget) ? prefs.maxBudget : 60000
  );
  const safeMinBudget = Math.min(
    safeMaxBudget,
    Math.max(0, Number.isFinite(prefs.minBudget) ? prefs.minBudget : 0)
  );

  const flags = getPropertyUnknownFlags(property);
  const sourceInfo = getPropertySourceInfo(property);

  const { ratios, percentages } = normalizeMcdaWeights(prefs.weights, {
    budget: !flags.budgetUnknown,
    location: !flags.locationUnknown,
    amenities: !flags.amenitiesUnknown,
    transport: !flags.transportUnknown,
    community: !flags.communityUnknown,
  });

  // 1. BUDGET FACTOR
  let budgetScore: number | null = null;
  let budgetExplanation = '';
  let budgetStatus: RecommendationResult['budgetStatus'] = 'unknown';
  let budgetExcessAmount = 0;
  let budgetExcessPercent = 0;

  if (flags.budgetUnknown) {
    budgetExplanation = 'Monthly rent is unknown (unavailable in source dataset; excluded from weighting).';
  } else if (property.rent <= safeMaxBudget && property.rent >= safeMinBudget) {
    budgetStatus = 'within_budget';
    const budgetSpan = safeMaxBudget - safeMinBudget;
    const headroomRatio = budgetSpan > 0 ? (safeMaxBudget - property.rent) / budgetSpan : 0.5;
    budgetScore = Math.min(100, Math.max(0, Math.round(85 + headroomRatio * 15)));
    const savings = safeMaxBudget - property.rent;
    budgetExplanation = `Rent ₹${property.rent.toLocaleString('en-IN')}/mo is within budget ceiling (₹${savings.toLocaleString('en-IN')} headroom).`;
  } else if (property.rent > safeMaxBudget) {
    budgetStatus = 'over_budget';
    budgetExcessAmount = property.rent - safeMaxBudget;
    budgetExcessPercent = (budgetExcessAmount / safeMaxBudget) * 100;
    budgetScore = Math.min(100, Math.max(0, Math.round(100 - budgetExcessPercent * 2.2)));
    budgetExplanation = `Exceeds max budget by ₹${budgetExcessAmount.toLocaleString('en-IN')} (+${budgetExcessPercent.toFixed(1)}%). Ineligible as an exact match.`;
  } else {
    budgetStatus = 'below_min_budget';
    budgetScore = 88;
    budgetExplanation = `Rent ₹${property.rent.toLocaleString('en-IN')}/mo is below target minimum ₹${safeMinBudget.toLocaleString('en-IN')} (still within ceiling).`;
  }

  // 2. LOCATION PROXIMITY & LOCALITY MATCH
  let locationScore: number | null = null;
  let locationExplanation = '';

  const isTargetLocality =
    prefs.targetLocality === 'All Localities' ||
    propertyMatchesLocality(property, prefs.targetLocality);

  if (flags.locationUnknown) {
    locationExplanation = `Coordinates and distance to hub are unknown for ${property.locality}; excluded from scoring (not treated as 0).`;
  } else {
    const distanceRatio = property.distance / Math.max(0.5, prefs.maxDistanceKm);

    if (distanceRatio <= 0.3) {
      locationScore = 100;
    } else if (distanceRatio <= 1.0) {
      locationScore = Math.round(100 - (distanceRatio - 0.3) * 35);
    } else {
      const excessDistRatio = distanceRatio - 1.0;
      locationScore = Math.max(10, Math.round(75 - excessDistRatio * 50));
    }

    if (isTargetLocality && prefs.targetLocality !== 'All Localities') {
      locationScore = Math.min(100, locationScore + 10);
      locationExplanation = `Direct match in ${property.locality} (${property.distance} km from ${property.nearestHub}).`;
    } else if (prefs.targetLocality !== 'All Localities') {
      locationScore = Math.max(15, locationScore - 15);
      locationExplanation = `Located in ${property.locality} instead of preferred ${prefs.targetLocality} (${property.distance} km to hub).`;
    } else {
      locationExplanation = `Proximity: ${property.distance} km from ${property.nearestHub} (Target ceiling: ${prefs.maxDistanceKm} km).`;
    }
    locationScore = Math.min(100, Math.max(0, locationScore));
  }

  // 3. AMENITIES MATCH
  const matchedAmenities: string[] = [];
  const missingAmenities: string[] = [];
  let amenitiesScore: number | null = null;
  let amenitiesExplanation = '';

  if (flags.amenitiesUnknown) {
    amenitiesExplanation =
      'Amenities list is unknown (unavailable in source dataset; excluded from weighting).';
  } else if (prefs.requiredAmenities.length > 0) {
    prefs.requiredAmenities.forEach((req) => {
      const found = property.amenities.some((a) => amenityMatchesTerm(a, req));
      if (found) {
        matchedAmenities.push(req);
      } else {
        missingAmenities.push(req);
      }
    });

    const matchRatio = matchedAmenities.length / prefs.requiredAmenities.length;
    amenitiesScore = Math.min(100, Math.max(0, Math.round(matchRatio * 100)));
    amenitiesExplanation = `Matched ${matchedAmenities.length} of ${prefs.requiredAmenities.length} required amenities (${matchedAmenities.join(', ') || 'None'}).`;
  } else {
    amenitiesScore = Math.min(
      100,
      Math.max(0, Math.round((property.amenities.length / 8) * 100))
    );
    amenitiesExplanation = `Amenity profile with ${property.amenities.length} bundled facilities.`;
  }

  // 4. PUBLIC TRANSPORT ACCESSIBILITY
  let transportScore: number | null = null;
  let transportExplanation = '';

  if (flags.transportUnknown) {
    transportExplanation =
      'Transit and metro distance metrics are unknown; excluded from scoring (not treated as 0).';
  } else {
    const metroDist = property.transport.distanceToMetroKm;
    if (property.transport.metroConnectivity) {
      if (metroDist <= 0.6) {
        transportScore = 100;
        transportExplanation = `Strong metro access: ${metroDist} km to ${property.transport.nearestMetroStation}. ${property.transport.busStopProximity}.`;
      } else if (metroDist <= 1.5) {
        transportScore = 88;
        transportExplanation = `Good metro connectivity: ${metroDist} km to ${property.transport.nearestMetroStation}. ${property.transport.busStopProximity}.`;
      } else {
        transportScore = 75;
        transportExplanation = `Feeder metro accessible at ${metroDist} km (${property.transport.nearestMetroStation}).`;
      }
    } else {
      transportScore = 55;
      transportExplanation = `No direct metro corridor. Served by bus/cabs (${property.transport.busStopProximity}).`;
    }

    if (prefs.requiresMetro && (!property.transport.metroConnectivity || metroDist > 2.0)) {
      transportScore = Math.max(20, transportScore - 25);
      transportExplanation += ' (User prioritized close metro access; adjusted).';
    }
    transportScore = Math.min(100, Math.max(0, transportScore));
  }

  // 5. COMMUNITY LIVING INDEX (with explicit sample vs verified vs unknown provenance)
  let communityScore: number | null = null;
  let communityExplanation = '';
  let communityDataStatus: RecommendationResult['communityDataStatus'] = 'unknown';
  let communityStatusLabel =
    'Community information unavailable (excluded from scoring; no synthetic score assigned).';

  if (flags.communityUnknown) {
    communityDataStatus = 'unknown';
    communityStatusLabel =
      'Community data unavailable (not evaluated; no placeholder score assigned).';
    communityExplanation =
      'Community livability data is unavailable in the source record; excluded from weighted scoring.';
  } else {
    communityScore = Math.min(100, Math.max(0, Number(property.communityScore)));
    if (sourceInfo.isVerifiedListing) {
      communityDataStatus = 'verified';
      communityStatusLabel = `Verified Community Index: ${communityScore}/100`;
      communityExplanation = `Verified community rating of ${communityScore}/100 (Safety: ${property.communityBreakdown.safetyAndLighting}, Walkability: ${property.communityBreakdown.walkabilityAndTransit}, Social: ${property.communityBreakdown.socialAndDining}).`;
    } else if (sourceInfo.isSample) {
      communityDataStatus = 'sample';
      communityStatusLabel = `Illustrative Sample Score: ${communityScore}/100 (academic sample, not real-world verified)`;
      communityExplanation = `Sample dataset community score of ${communityScore}/100 (illustrative academic metric, not verified real-world measurement; Safety: ${property.communityBreakdown.safetyAndLighting}, Walkability: ${property.communityBreakdown.walkabilityAndTransit}).`;
    } else {
      communityDataStatus = 'pending';
      communityStatusLabel = `Submitted Metric (Pending Verification): ${communityScore}/100`;
      communityExplanation = `Submitted community rating of ${communityScore}/100 (pending admin verification).`;
    }
  }

  // NORMALIZED WEIGHTED CONTRIBUTIONS OVER EVALUATED FACTORS ONLY (0-100)
  const rawScoreList = [
    budgetScore,
    locationScore,
    amenitiesScore,
    transportScore,
    communityScore,
  ];
  const ratioList = [
    ratios.budget,
    ratios.location,
    ratios.amenities,
    ratios.transport,
    ratios.community,
  ];

  const exactTenths = rawScoreList.map((s, idx) =>
    s === null ? 0 : s * ratioList[idx] * 10
  );
  const exactTotalTenths = exactTenths.reduce((acc, v) => acc + v, 0);
  const targetTotalTenths = Math.min(1000, Math.max(0, Math.round(exactTotalTenths)));
  const [
    budgetContribution,
    locationContribution,
    amenitiesContribution,
    transportContribution,
    communityContribution,
  ] = apportionTenths(exactTenths, targetTotalTenths);

  const mcdaBaseScore = Math.min(100, Math.max(0, targetTotalTenths / 10));
  const mlValuation = computeHybridMlValuation(property, mlPrediction);
  const totalSuitability = mlValuation
    ? Math.min(
        100,
        Math.max(0, Math.round((mcdaBaseScore + mlValuation.hybridAdjustmentPoints) * 10) / 10)
      )
    : mcdaBaseScore;

  const extractedBhkForBench = extractPropertyBhk(property);
  const currentMarketComparison =
    !flags.isHistorical &&
    property.category === 'Residential' &&
    currentMarketBenchmarks &&
    currentMarketBenchmarks.length > 0 &&
    extractedBhkForBench !== null
      ? buildPropertyCurrentMarketBenchmark({
          benchmarks: currentMarketBenchmarks,
          locality: property.locality,
          bhk: extractedBhkForBench,
          mlPredictedRent: mlValuation?.predictedRent ?? null,
          actualRent: Number.isFinite(property.rent) && property.rent > 0 ? property.rent : null,
        })
      : null;

  const budgetSubFactor: ScoreSubFactor = {
    rawScore: budgetScore,
    isUnknown: flags.budgetUnknown,
    weightPercentage: flags.budgetUnknown ? 0 : percentages.budget,
    weightedContribution: budgetContribution,
    explanation: budgetExplanation,
  };

  const locationSubFactor: ScoreSubFactor = {
    rawScore: locationScore,
    isUnknown: flags.locationUnknown,
    weightPercentage: flags.locationUnknown ? 0 : percentages.location,
    weightedContribution: locationContribution,
    explanation: locationExplanation,
  };

  const amenitiesSubFactor = {
    rawScore: amenitiesScore,
    isUnknown: flags.amenitiesUnknown,
    weightPercentage: flags.amenitiesUnknown ? 0 : percentages.amenities,
    weightedContribution: amenitiesContribution,
    explanation: amenitiesExplanation,
    matched: matchedAmenities,
    missing: missingAmenities,
  };

  const transportSubFactor: ScoreSubFactor = {
    rawScore: transportScore,
    isUnknown: flags.transportUnknown,
    weightPercentage: flags.transportUnknown ? 0 : percentages.transport,
    weightedContribution: transportContribution,
    explanation: transportExplanation,
  };

  const communitySubFactor: ScoreSubFactor = {
    rawScore: communityScore,
    isUnknown: flags.communityUnknown,
    weightPercentage: flags.communityUnknown ? 0 : percentages.community,
    weightedContribution: communityContribution,
    explanation: communityExplanation,
  };

  // STRUCTURED ELIGIBILITY & EXPLANATION METADATA
  const preferredBhk: PreferredBhkOption = prefs.preferredBhk ?? 'Any';
  const preferredFurnishing: PreferredFurnishingOption = prefs.preferredFurnishing ?? 'Any';
  const extractedBhk = extractPropertyBhk(property);
  const bhkMatch = matchesBhkPreference(property, preferredBhk);
  const furnishingMatch = matchesFurnishingPreference(property, preferredFurnishing);
  const normalizedFurnishing = normalizePropertyFurnishing(property.specs?.furnishing);

  const minCommunity = Math.max(0, Number(prefs.minCommunityScore) || 0);
  const communityThresholdMet =
    minCommunity <= 0 ? true : !flags.communityUnknown && (communityScore ?? 0) >= minCommunity;

  const propertyTypeLabel =
    property.category === 'Student PG'
      ? `Student PG · ${property.specs?.pgRoomSharing || property.specs?.occupancyOrType || 'PG Room'}`
      : property.specs?.residentialBhk
        ? `Residential · ${property.specs.residentialBhk}`
        : extractedBhk !== null
          ? `${property.category} · ${extractedBhk} BHK`
          : `${property.category} · ${property.specs?.occupancyOrType || 'Standard'}`;

  const unknownFactors: string[] = [];
  if (flags.budgetUnknown) unknownFactors.push('Monthly rent unavailable');
  if (flags.locationUnknown) unknownFactors.push('Coordinates / hub distance unavailable');
  if (flags.amenitiesUnknown) unknownFactors.push('Amenities list unavailable');
  if (flags.transportUnknown) unknownFactors.push('Transit / metro distance unavailable');
  if (flags.communityUnknown) unknownFactors.push('Community livability data unavailable');
  if (flags.depositUnknown) unknownFactors.push('Security deposit unavailable');

  const evaluatedFactors: string[] = [];
  if (!flags.budgetUnknown) evaluatedFactors.push('budget');
  if (!flags.locationUnknown) evaluatedFactors.push('location');
  if (!flags.amenitiesUnknown) evaluatedFactors.push('amenities');
  if (!flags.transportUnknown) evaluatedFactors.push('transport');
  if (!flags.communityUnknown) evaluatedFactors.push('community');

  const mismatchReasons: string[] = [];
  if (flags.budgetUnknown) {
    mismatchReasons.push('Monthly rent unavailable');
  } else if (budgetStatus === 'over_budget') {
    mismatchReasons.push(
      `Over budget by ₹${budgetExcessAmount.toLocaleString('en-IN')} (+${budgetExcessPercent.toFixed(1)}%)`
    );
  }
  if (!bhkMatch) {
    mismatchReasons.push(
      extractedBhk !== null
        ? `Layout is ${extractedBhk} BHK (requested ${preferredBhk})`
        : `${property.category} does not match requested ${preferredBhk}`
    );
  }
  if (!furnishingMatch) {
    mismatchReasons.push(
      `Furnishing is ${property.specs?.furnishing || normalizedFurnishing} (requested ${preferredFurnishing})`
    );
  }
  if (!communityThresholdMet) {
    mismatchReasons.push(
      flags.communityUnknown
        ? `Community data unavailable (cannot verify minimum ${minCommunity}/100 requirement)`
        : `Community score ${communityScore}/100 is below minimum threshold ${minCommunity}/100`
    );
  }

  const rankingReasons: string[] = [];
  if (flags.isHistorical) {
    rankingReasons.push('Historical April–July 2022 record (excluded from live availability).');
  } else {
    if (budgetStatus === 'within_budget') {
      rankingReasons.push(
        `Within ₹${safeMaxBudget.toLocaleString('en-IN')} ceiling (₹${(safeMaxBudget - property.rent).toLocaleString('en-IN')} monthly buffer).`
      );
    } else if (budgetStatus === 'below_min_budget') {
      rankingReasons.push(`Affordable option within max ceiling (below ₹${safeMinBudget.toLocaleString('en-IN')} target floor).`);
    } else if (budgetStatus === 'over_budget') {
      rankingReasons.push(
        `Exceeds budget by ₹${budgetExcessAmount.toLocaleString('en-IN')} (+${budgetExcessPercent.toFixed(1)}%).`
      );
    }

    if (preferredBhk !== 'Any' && bhkMatch) {
      rankingReasons.push(`Matches requested ${preferredBhk} residential configuration.`);
    }
    if (preferredFurnishing !== 'Any' && furnishingMatch) {
      rankingReasons.push(`Matches ${preferredFurnishing} furnishing preference.`);
    }
    if (!flags.locationUnknown && (locationScore ?? 0) >= 90) {
      rankingReasons.push(
        `Strong proximity (${property.distance} km to ${property.nearestHub}).`
      );
    }
    if (!flags.amenitiesUnknown && prefs.requiredAmenities.length > 0) {
      rankingReasons.push(
        `Matched ${matchedAmenities.length}/${prefs.requiredAmenities.length} priority amenities.`
      );
    }
    if (!flags.transportUnknown && (transportScore ?? 0) >= 88) {
      rankingReasons.push(
        `Metro access at ${property.transport.distanceToMetroKm} km (${property.transport.nearestMetroStation}).`
      );
    }
    if (!flags.communityUnknown) {
      rankingReasons.push(
        sourceInfo.isSample
          ? `Sample community index ${communityScore}/100 (illustrative academic data).`
          : `Community index ${communityScore}/100.`
      );
    }
    if (mlValuation && mlValuation.domainApplicability === 'direct_residential') {
      rankingReasons.push(
        `ML Price Benchmark: Estimated ₹${mlValuation.predictedRent.toLocaleString('en-IN')}/mo (${mlValuation.valuationLabel}; ${mlValuation.hybridAdjustmentPoints >= 0 ? '+' : ''}${mlValuation.hybridAdjustmentPoints.toFixed(1)} hybrid pts).`
      );
    }
    if (currentMarketComparison) {
      rankingReasons.push(
        `Current Market Snapshot (${currentMarketComparison.locality} ${currentMarketComparison.bhkLabel}, ${currentMarketComparison.asOfDate}): Median ₹${currentMarketComparison.medianRentInr.toLocaleString('en-IN')}/mo (IQR ₹${currentMarketComparison.p25RentInr.toLocaleString('en-IN')}–₹${currentMarketComparison.p75RentInr.toLocaleString('en-IN')}, n=${currentMarketComparison.listingsCount}; ${currentMarketComparison.askingVsCurrentLabel}).`
      );
    }
    if (sourceInfo.isGenuineManualImport) {
      rankingReasons.push(
        `Source "${sourceInfo.sourceName}" (${sourceInfo.availabilityInfo.statusLabel}).`
      );
    }
    if (unknownFactors.length > 0) {
      rankingReasons.push(
        `Excluded unavailable factors without penalty: ${unknownFactors.join(', ')}.`
      );
    }
  }

  const matchType: RecommendationResult['matchType'] =
    mismatchReasons.length === 0
      ? 'exact'
      : budgetStatus === 'over_budget'
        ? 'over_budget_alternative'
        : 'partial_alternative';

  // KEY HIGHLIGHTS GENERATOR
  const highlights: string[] = [];
  if (flags.isHistorical) {
    highlights.push('Historical Dataset Record (Excluded from Live Recommendations)');
  } else {
    if (budgetStatus === 'over_budget') {
      highlights.push(`Over Budget by ₹${budgetExcessAmount.toLocaleString('en-IN')}`);
    } else if ((budgetScore ?? 0) >= 95) {
      highlights.push('Optimal Budget Match');
    }
    if (preferredBhk !== 'Any' && bhkMatch) highlights.push(`Matches ${preferredBhk}`);
    if (!flags.locationUnknown && (locationScore ?? 0) >= 90) {
      highlights.push(`Prime Hub Proximity (${property.distance} km)`);
    }
    if (!flags.transportUnknown && (transportScore ?? 0) >= 90) {
      highlights.push('Close Metro Connectivity');
    }
    if (!flags.communityUnknown && (communityScore ?? 0) >= 90) {
      highlights.push(
        sourceInfo.isSample
          ? `Sample Community Score (${communityScore}/100)`
          : `Top Community Rating (${communityScore}/100)`
      );
    }
    if (!flags.amenitiesUnknown && matchedAmenities.length >= 2) {
      highlights.push(`${matchedAmenities.length} Priority Amenities Matched`);
    }
    if (highlights.length === 0) highlights.push('Evaluated Multi-Criteria Profile');
  }

  return {
    property,
    suitabilityScore: totalSuitability,
    mcdaBaseScore,
    mlValuation,
    currentMarketComparison,
    rank: 0,
    matchType,
    budgetStatus,
    budgetExcessAmount,
    budgetExcessPercent,
    extractedBhk,
    propertyTypeLabel,
    bhkMatch,
    furnishingMatch,
    communityThresholdMet,
    communityDataStatus,
    communityStatusLabel,
    unknownFactors,
    evaluatedFactors,
    rankingReasons,
    mismatchReasons,
    breakdown: {
      budget: budgetSubFactor,
      location: locationSubFactor,
      amenities: amenitiesSubFactor,
      transport: transportSubFactor,
      community: communitySubFactor,
    },
    keyHighlights: highlights.slice(0, 3),
  };
};

export interface RecommendationEvaluation {
  exactMatches: RecommendationResult[];
  nearbyAlternatives: RecommendationResult[];
  hasExactMatches: boolean;
  emptyReason: string | null;
  alternativesMessage: string | null;
  totalPublicEvaluated: number;
  excludedStats: {
    overBudgetCount: number;
    farOverBudgetCount: number;
    bhkMismatchCount: number;
    furnishingMismatchCount: number;
    belowCommunityThresholdCount: number;
    unknownCommunityExcludedCount: number;
  };
}

export interface EvaluateRecommendationsOptions {
  mlPredictionsById?: Record<string, RentPredictionResult>;
  currentMarketBenchmarks?: CurrentMarketBenchmarkRecord[];
}

/**
 * Evaluates all public properties against strict eligibility rules (maxBudget, BHK, furnishing,
 * minCommunityScore) and returns exact matches plus clearly labelled nearby alternatives when needed.
 */
export const evaluateRecommendations = (
  properties: Property[],
  prefs: RecommendationPreferences,
  options?: EvaluateRecommendationsOptions
): RecommendationEvaluation => {
  const safeMaxBudget = Math.max(
    1,
    Number.isFinite(prefs.maxBudget) ? prefs.maxBudget : 60000
  );
  const preferredBhk: PreferredBhkOption = prefs.preferredBhk ?? 'Any';
  const preferredFurnishing: PreferredFurnishingOption = prefs.preferredFurnishing ?? 'Any';
  const minCommunity = Math.max(0, Number(prefs.minCommunityScore) || 0);

  // 1. Public recommendation engine must ONLY evaluate approved, published, non-private, non-historical listings
  let candidateProperties = properties.filter(
    (p) => isApprovedPublicProperty(p) && !isHistoricalDatasetProperty(p)
  );
  if (prefs.preferredCategory !== 'All') {
    const targetCat = normalizePropertyCategory(prefs.preferredCategory) || prefs.preferredCategory;
    candidateProperties = candidateProperties.filter(
      (p) => (normalizePropertyCategory(p.category) || p.category) === targetCat
    );
  }

  // 2. Score every candidate property deterministically (plus optional bounded ML price-fairness signal)
  const scoredAll = candidateProperties.map((prop) =>
    calculatePropertySuitability(
      prop,
      prefs,
      options?.mlPredictionsById?.[prop.id],
      options?.currentMarketBenchmarks
    )
  );

  let overBudgetCount = 0;
  let farOverBudgetCount = 0;
  let bhkMismatchCount = 0;
  let furnishingMismatchCount = 0;
  let belowCommunityThresholdCount = 0;
  let unknownCommunityExcludedCount = 0;

  const exactPool: RecommendationResult[] = [];
  const alternativePool: RecommendationResult[] = [];

  for (const item of scoredAll) {
    const withinBudget =
      item.budgetStatus === 'within_budget' || item.budgetStatus === 'below_min_budget';
    const isOverBudget = item.budgetStatus === 'over_budget';
    const isNearbyOverBudget =
      isOverBudget && item.property.rent <= safeMaxBudget * NEARBY_OVER_BUDGET_MULTIPLIER;

    if (isOverBudget) {
      overBudgetCount += 1;
      if (!isNearbyOverBudget) {
        farOverBudgetCount += 1;
      }
    }
    if (!item.bhkMatch) bhkMismatchCount += 1;
    if (!item.furnishingMatch) furnishingMismatchCount += 1;
    if (!item.communityThresholdMet) {
      belowCommunityThresholdCount += 1;
      if (item.communityDataStatus === 'unknown') {
        unknownCommunityExcludedCount += 1;
      }
    }

    if (
      withinBudget &&
      item.bhkMatch &&
      item.furnishingMatch &&
      item.communityThresholdMet
    ) {
      exactPool.push({ ...item, matchType: 'exact' });
    } else {
      // Over-budget alternatives must strictly obey BHK, furnishing, and minCommunityScore filters
      if (!item.bhkMatch) continue;
      if (!item.furnishingMatch) continue;
      if (!item.communityThresholdMet) continue;
      if (!isOverBudget || !isNearbyOverBudget) continue;
      alternativePool.push(item);
    }
  }

  exactPool.sort(
    (a, b) =>
      b.suitabilityScore - a.suitabilityScore ||
      a.property.rent - b.property.rent ||
      b.property.communityScore - a.property.communityScore
  );

  const exactMatches = exactPool.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  alternativePool.sort(
    (a, b) =>
      a.budgetExcessAmount - b.budgetExcessAmount ||
      b.suitabilityScore - a.suitabilityScore ||
      a.property.rent - b.property.rent
  );

  const nearbyAlternatives =
    exactMatches.length === 0
      ? alternativePool.slice(0, 5).map((item, idx) => ({
          ...item,
          matchType: 'over_budget_alternative' as const,
          rank: idx + 1,
        }))
      : [];

  let emptyReason: string | null = null;
  let alternativesMessage: string | null = null;

  if (exactMatches.length === 0) {
    const reasons: string[] = [];
    if (candidateProperties.length === 0) {
      reasons.push(
        `No approved public listings exist under the "${prefs.preferredCategory}" category.`
      );
    } else {
      if (overBudgetCount > 0) {
        reasons.push(
          `${overBudgetCount} ${overBudgetCount === 1 ? 'listing exceeds' : 'listings exceed'} your ₹${safeMaxBudget.toLocaleString('en-IN')} maximum budget${
            farOverBudgetCount > 0
              ? ` (${farOverBudgetCount} excluded as far above budget, >50% over ceiling)`
              : ''
          }.`
        );
      }
      if (preferredBhk !== 'Any' && bhkMismatchCount === candidateProperties.length) {
        reasons.push(`No approved public ${preferredBhk} residential listings are currently available.`);
      } else if (preferredBhk !== 'Any' && bhkMismatchCount > 0) {
        reasons.push(`${bhkMismatchCount} listings did not match ${preferredBhk}.`);
      }
      if (preferredFurnishing !== 'Any' && furnishingMismatchCount > 0) {
        reasons.push(
          `${furnishingMismatchCount} listings did not match ${preferredFurnishing} furnishing.`
        );
      }
      if (minCommunity > 0 && belowCommunityThresholdCount > 0) {
        reasons.push(
          `${belowCommunityThresholdCount} listings fell below your ${minCommunity}/100 minimum community threshold${
            unknownCommunityExcludedCount > 0
              ? ` (${unknownCommunityExcludedCount} with unknown community data)`
              : ''
          }.`
        );
      }
    }
    emptyReason = reasons.join(' ');

    if (nearbyAlternatives.length > 0) {
      alternativesMessage = OVER_BUDGET_ALTERNATIVES_NOTICE;
    } else if (overBudgetCount > 0) {
      alternativesMessage = `No properties currently match your ₹${safeMaxBudget.toLocaleString('en-IN')} budget or nearby range (within +50%) under the selected BHK, furnishing, and community filters.`;
    } else if (minCommunity > 0 && belowCommunityThresholdCount > 0) {
      alternativesMessage = `No properties currently meet your minimum community score of ${minCommunity}/100 with the selected filters.`;
    } else {
      alternativesMessage =
        'No approved public properties currently match all selected criteria.';
    }
  }

  return {
    exactMatches,
    nearbyAlternatives,
    hasExactMatches: exactMatches.length > 0,
    emptyReason,
    alternativesMessage,
    totalPublicEvaluated: candidateProperties.length,
    excludedStats: {
      overBudgetCount,
      farOverBudgetCount,
      bhkMismatchCount,
      furnishingMismatchCount,
      belowCommunityThresholdCount,
      unknownCommunityExcludedCount,
    },
  };
};

/**
 * Ranks strictly eligible matching properties given user preference criteria.
 * Excludes over-budget, mismatched BHK/furnishing, below-minCommunityScore, pending, private, and historical records.
 */
export const rankProperties = (
  properties: Property[],
  prefs: RecommendationPreferences,
  options?: EvaluateRecommendationsOptions
): RecommendationResult[] => {
  return evaluateRecommendations(properties, prefs, options).exactMatches;
};
