/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  buildPropertyCurrentMarketBenchmark,
  type CurrentMarketBenchmarkRecord,
  type PropertyCurrentMarketBenchmark,
} from './currentMarketBenchmark.ts';

export interface RentPredictionInput {
  bhk?: number | null;
  sizeSqFt?: number | null;
  bathrooms?: number | null;
  floor?: string | number | null;
  totalFloors?: number | null;
  areaType?: string | null;
  furnishingStatus?: string | null;
  locality?: string | null;
  tenantPreferred?: string | null;
  pointOfContact?: string | null;
  actualRent?: number | null;
  category?: string | null;
}

export interface CompactDecisionNode {
  /** Feature index (-1 indicates leaf node) */
  f: number;
  /** Split threshold (or leaf log1p(rent) value when f === -1) */
  v: number;
  /** Left child index (when x[f] <= v) */
  l: number;
  /** Right child index (when x[f] > v) */
  r: number;
}

export type CompactTree = CompactDecisionNode[];

export interface LocalityPriorStats {
  count: number;
  sumLogRent: number;
  meanLogRent: number;
}

export interface ModelEvaluationMetrics {
  modelId: 'random_forest' | 'linear_regression' | 'gradient_boosting';
  modelName: string;
  maeInr: number;
  rmseInr: number;
  r2Score: number;
  logRmse: number;
  logR2Score: number;
  medianAeInr: number;
  isPrimaryProduction: boolean;
}

export interface GlobalFeatureImportance {
  featureKey: string;
  label: string;
  importancePercent: number;
  rmseIncreaseInr: number;
}

export interface DatasetInspectionMetadata {
  datasetName: string;
  sourceCsvPath: string;
  cleanedCsvPath: string;
  cityScope: string;
  dateRange: {
    earliest: string;
    latest: string;
  };
  totalOriginalRows: number;
  bengaluruRawRows: number;
  removedRowsCount: number;
  totalCleanedRows: number;
  uniqueLocalitiesCount: number;
  targetVariable: string;
  rentDistribution: {
    min: number;
    p25: number;
    median: number;
    mean: number;
    p75: number;
    max: number;
  };
  inputColumns: string[];
  modelFeatures: Array<{ key: string; label: string; kind: 'numeric' | 'categorical' | 'encoded' }>;
}

export interface TrainedRentModelArtifact {
  schemaVersion: number;
  trainedAt: string;
  randomSeed: number;
  primaryModelId: 'random_forest';
  split: {
    strategy: string;
    trainRatio: number;
    trainCount: number;
    testCount: number;
  };
  datasetMetadata: DatasetInspectionMetadata;
  preprocessing: {
    featureKeys: string[];
    featureLabels: string[];
    numericMedians: {
      bhk: number;
      sizeSqFt: number;
      bathroom: number;
      floorNumber: number;
      totalFloors: number;
    };
    defaultCategorical: {
      areaType: string;
      furnishingStatus: string;
      tenantPreferred: string;
      pointOfContact: string;
    };
    scalerMeans: number[];
    scalerStds: number[];
    globalTrainMeanLogRent: number;
    localitySmoothingM: number;
    localityStats: Record<string, LocalityPriorStats>;
    tokenLocalityStats: Record<string, LocalityPriorStats>;
    duanSmearingFactorRf: number;
    duanSmearingFactorLinear: number;
    duanSmearingFactorGb: number;
  };
  randomForest: {
    numTrees: number;
    maxDepth: number;
    minSamplesSplit: number;
    minSamplesLeaf: number;
    maxFeaturesRatio: number;
    trees: CompactTree[];
  };
  linearRegression: {
    l2Alpha: number;
    intercept: number;
    weights: number[];
  };
  gradientBoosting: {
    numTrees: number;
    learningRate: number;
    maxDepth: number;
    minSamplesLeaf: number;
    subsampleRatio: number;
    baseLogPrediction: number;
    trees: CompactTree[];
  };
  evaluationMetrics: {
    primary: ModelEvaluationMetrics;
    comparison: ModelEvaluationMetrics[];
    testResidualCoverage: {
      treeIntervalEmpiricalCoveragePercent: number;
      testMeanAbsoluteErrorInr: number;
      testRmseInr: number;
    };
  };
  featureImportances: GlobalFeatureImportance[];
  disclaimer: string;
}

export interface LocalFeatureContribution {
  featureGroup: string;
  displayValue: string;
  impactInr: number;
  direction: 'increases' | 'decreases' | 'neutral';
  description: string;
}

export type RentDomainApplicability =
  | 'direct_residential'
  | 'non_residential_reference';

export interface RentPredictionResult {
  predictedRent: number;
  predictionInterval: {
    low: number;
    high: number;
    method: string;
  };
  actualRent: number | null;
  differenceAmount: number | null;
  differencePercent: number | null;
  valuationStatus: 'below_estimate' | 'near_estimate' | 'above_estimate' | 'no_actual_rent';
  valuationLabel: string;
  domainApplicability: RentDomainApplicability;
  domainNote: string;
  localityMatchedInTraining: boolean;
  localityMatchLabel: string;
  usedDefaultsForMissing: string[];
  topFeatureContributions: LocalFeatureContribution[];
  modelName: string;
  modelMetrics: ModelEvaluationMetrics;
  modelComparison: ModelEvaluationMetrics[];
  globalFeatureImportances: GlobalFeatureImportance[];
  datasetInfo: {
    totalRecords: number;
    trainCount: number;
    testCount: number;
    dateRange: { earliest: string; latest: string };
  };
  currentMarketBenchmark?: PropertyCurrentMarketBenchmark | null;
  disclaimer: string;
}

export const ML_FEATURE_DEFS: Array<{
  key: string;
  label: string;
  kind: 'numeric' | 'categorical' | 'encoded';
}> = [
  { key: 'bhk', label: 'Bedroom Configuration (BHK)', kind: 'numeric' },
  { key: 'sizeSqFt', label: 'Carpet / Super Built-up Area (sq.ft)', kind: 'numeric' },
  { key: 'logSizeSqFt', label: 'Log Area (ln sq.ft)', kind: 'numeric' },
  { key: 'bathroom', label: 'Bathrooms', kind: 'numeric' },
  { key: 'sqFtPerBhk', label: 'Area per BHK (sq.ft/room)', kind: 'numeric' },
  { key: 'bathroomPerBhk', label: 'Bathroom-to-BHK Ratio', kind: 'numeric' },
  { key: 'floorNumber', label: 'Unit Floor Level', kind: 'numeric' },
  { key: 'totalFloors', label: 'Total Building Floors', kind: 'numeric' },
  { key: 'floorRatio', label: 'Relative Floor Height Ratio', kind: 'numeric' },
  {
    key: 'localityTargetPrior',
    label: 'Locality Historical Rent Index (Train-Only Smoothed)',
    kind: 'encoded',
  },
  {
    key: 'localityLogFreq',
    label: 'Locality Listing Density (ln count)',
    kind: 'encoded',
  },
  { key: 'isAreaCarpet', label: 'Area Type: Carpet Area', kind: 'categorical' },
  { key: 'isFurnished', label: 'Furnishing: Fully Furnished', kind: 'categorical' },
  { key: 'isSemiFurnished', label: 'Furnishing: Semi-Furnished', kind: 'categorical' },
  { key: 'isUnfurnished', label: 'Furnishing: Unfurnished', kind: 'categorical' },
  { key: 'isTenantBachelors', label: 'Tenant Preferred: Bachelors', kind: 'categorical' },
  { key: 'isTenantFamily', label: 'Tenant Preferred: Family', kind: 'categorical' },
  { key: 'isContactAgent', label: 'Point of Contact: Agent', kind: 'categorical' },
  { key: 'isLargeLuxuryHome', label: 'Large Configuration (3+ BHK & >=1800 sq.ft)', kind: 'numeric' },
];

export const HISTORICAL_ML_DISCLAIMER =
  'ML estimates are generated by a Random Forest Regressor trained on 879 historical Bengaluru residential rental records (April–July 2022). They serve as an analytical reference and do not guarantee current real-world market prices.';

export function normalizeLocalityKey(raw?: string | null): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[,;.\s]+$/g, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ');
}

export function extractPrimaryLocalityToken(raw?: string | null): string {
  const norm = normalizeLocalityKey(raw);
  if (!norm) return '';
  const parts = norm.split(',').map((p) => p.trim()).filter(Boolean);
  const candidate = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  return candidate
    .replace(/\b(phase\s*\d+|stage\s*\d+|sector\s*\d+|\d+(st|nd|rd|th)\s*block|\d+(st|nd|rd|th)\s*main|bengaluru|bangalore)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFloorMetadata(
  rawFloor: string | number | null | undefined,
  explicitTotalFloors: number | null | undefined,
  fallbackFloor: number,
  fallbackTotalFloors: number
): { floorNumber: number; totalFloors: number; usedFallback: boolean } {
  if (typeof rawFloor === 'number' && Number.isFinite(rawFloor)) {
    const cleanFloor = Math.max(-2, Math.min(80, rawFloor));
    const cleanTotal =
      typeof explicitTotalFloors === 'number' && Number.isFinite(explicitTotalFloors) && explicitTotalFloors >= 1
        ? Math.max(Math.max(1, cleanFloor), Math.min(80, Math.round(explicitTotalFloors)))
        : Math.max(Math.max(1, cleanFloor), fallbackTotalFloors);
    return { floorNumber: cleanFloor, totalFloors: cleanTotal, usedFallback: false };
  }

  const text = typeof rawFloor === 'string' ? rawFloor.trim() : '';
  if (!text) {
    const total =
      typeof explicitTotalFloors === 'number' && Number.isFinite(explicitTotalFloors) && explicitTotalFloors >= 1
        ? Math.min(80, Math.round(explicitTotalFloors))
        : fallbackTotalFloors;
    return { floorNumber: fallbackFloor, totalFloors: total, usedFallback: true };
  }

  const outOfMatch = text.match(/^(ground|upper\s*basement|lower\s*basement|-?\d+)\s+out\s+of\s+(\d+)$/i);
  if (outOfMatch) {
    const levelRaw = outOfMatch[1].toLowerCase();
    let floorNum = fallbackFloor;
    if (levelRaw === 'ground') floorNum = 0;
    else if (levelRaw.includes('upper')) floorNum = -0.5;
    else if (levelRaw.includes('lower')) floorNum = -1;
    else {
      const parsed = Number(levelRaw);
      if (Number.isFinite(parsed)) floorNum = parsed;
    }
    const parsedTotal = Number(outOfMatch[2]);
    const totalNum =
      Number.isFinite(parsedTotal) && parsedTotal >= 1
        ? Math.max(Math.max(1, floorNum), Math.min(80, parsedTotal))
        : fallbackTotalFloors;
    return { floorNumber: floorNum, totalFloors: totalNum, usedFallback: false };
  }

  const simpleNum = Number(text);
  if (Number.isFinite(simpleNum)) {
    const cleanFloor = Math.max(-2, Math.min(80, simpleNum));
    const cleanTotal =
      typeof explicitTotalFloors === 'number' && Number.isFinite(explicitTotalFloors) && explicitTotalFloors >= 1
        ? Math.max(Math.max(1, cleanFloor), Math.min(80, Math.round(explicitTotalFloors)))
        : Math.max(Math.max(1, cleanFloor), fallbackTotalFloors);
    return { floorNumber: cleanFloor, totalFloors: cleanTotal, usedFallback: false };
  }

  return { floorNumber: fallbackFloor, totalFloors: fallbackTotalFloors, usedFallback: true };
}

export function normalizeFurnishingCategory(raw?: string | null): 'Furnished' | 'Semi-Furnished' | 'Unfurnished' | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes('semi')) return 'Semi-Furnished';
  if (cleaned.includes('unfurnished')) return 'Unfurnished';
  if (cleaned.includes('furnished') || cleaned.includes('plug & play')) return 'Furnished';
  return null;
}

export function normalizeAreaTypeCategory(raw?: string | null): 'Carpet Area' | 'Super Area' | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes('carpet')) return 'Carpet Area';
  if (cleaned.includes('super')) return 'Super Area';
  return null;
}

export function normalizeTenantCategory(raw?: string | null): 'Bachelors' | 'Family' | 'Bachelors/Family' | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'bachelors') return 'Bachelors';
  if (cleaned === 'family') return 'Family';
  if (cleaned.includes('bachelor') && cleaned.includes('family')) return 'Bachelors/Family';
  return null;
}

export function normalizeContactCategory(raw?: string | null): 'Contact Agent' | 'Contact Owner' | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes('agent')) return 'Contact Agent';
  if (cleaned.includes('owner')) return 'Contact Owner';
  return null;
}

export function lookupLocalityPriorFromMaps(
  locality: string | null | undefined,
  localityStats: Record<string, LocalityPriorStats>,
  tokenLocalityStats: Record<string, LocalityPriorStats>,
  globalMeanLogRent: number,
  smoothingM: number
): {
  targetPrior: number;
  logFreq: number;
  matched: boolean;
  matchLabel: string;
} {
  const norm = normalizeLocalityKey(locality);
  if (!norm) {
    return {
      targetPrior: globalMeanLogRent,
      logFreq: 0,
      matched: false,
      matchLabel: 'Unknown locality (using Bengaluru training baseline)',
    };
  }

  const exact = localityStats[norm];
  if (exact && exact.count > 0) {
    const smoothed =
      (exact.sumLogRent + smoothingM * globalMeanLogRent) / (exact.count + smoothingM);
    return {
      targetPrior: smoothed,
      logFreq: Math.log1p(exact.count),
      matched: true,
      matchLabel: `Matched "${norm}" (${exact.count} historical training record${exact.count === 1 ? '' : 's'})`,
    };
  }

  const token = extractPrimaryLocalityToken(norm);
  if (token && tokenLocalityStats[token] && tokenLocalityStats[token].count > 0) {
    const stat = tokenLocalityStats[token];
    const smoothed =
      (stat.sumLogRent + smoothingM * globalMeanLogRent) / (stat.count + smoothingM);
    return {
      targetPrior: smoothed,
      logFreq: Math.log1p(stat.count),
      matched: true,
      matchLabel: `Matched broader "${token}" corridor (${stat.count} training records)`,
    };
  }

  // Fallback token substring scan in token stats
  if (token.length >= 4) {
    for (const [key, stat] of Object.entries(tokenLocalityStats)) {
      if (key.length >= 4 && (norm.includes(key) || key.includes(token))) {
        const smoothed =
          (stat.sumLogRent + smoothingM * globalMeanLogRent) / (stat.count + smoothingM);
        return {
          targetPrior: smoothed,
          logFreq: Math.log1p(stat.count),
          matched: true,
          matchLabel: `Matched nearby corridor "${key}" (${stat.count} training records)`,
        };
      }
    }
  }

  return {
    targetPrior: globalMeanLogRent,
    logFreq: 0,
    matched: false,
    matchLabel: `Unseen locality "${locality}" (using smoothed city baseline)`,
  };
}

export function buildFeatureVectorForInput(
  input: RentPredictionInput,
  prep: TrainedRentModelArtifact['preprocessing'],
  overrideLocalityLookup?: { targetPrior: number; logFreq: number; matched: boolean; matchLabel: string }
): {
  vector: number[];
  resolvedValues: {
    bhk: number;
    sizeSqFt: number;
    bathroom: number;
    floorNumber: number;
    totalFloors: number;
    areaType: 'Carpet Area' | 'Super Area';
    furnishingStatus: 'Furnished' | 'Semi-Furnished' | 'Unfurnished';
    tenantPreferred: 'Bachelors' | 'Family' | 'Bachelors/Family';
    pointOfContact: 'Contact Agent' | 'Contact Owner';
    localityMatched: boolean;
    localityMatchLabel: string;
  };
  usedDefaultsForMissing: string[];
} {
  const usedDefaultsForMissing: string[] = [];

  let bhk = Number(input.bhk);
  if (!Number.isFinite(bhk) || bhk <= 0 || bhk > 10) {
    bhk = prep.numericMedians.bhk;
    usedDefaultsForMissing.push(`BHK (defaulted to ${bhk})`);
  } else {
    bhk = Math.round(bhk);
  }

  let sizeSqFt = Number(input.sizeSqFt);
  if (!Number.isFinite(sizeSqFt) || sizeSqFt < 100 || sizeSqFt > 25000) {
    sizeSqFt = prep.numericMedians.sizeSqFt;
    usedDefaultsForMissing.push(`Area size (defaulted to ${sizeSqFt} sq.ft)`);
  }

  let bathroom = Number(input.bathrooms);
  if (!Number.isFinite(bathroom) || bathroom <= 0 || bathroom > 15) {
    bathroom = Math.max(1, Math.min(prep.numericMedians.bathroom, bhk));
    usedDefaultsForMissing.push(`Bathrooms (estimated ${bathroom})`);
  } else {
    bathroom = Math.round(bathroom);
  }

  const floorParsed = parseFloorMetadata(
    input.floor,
    input.totalFloors,
    prep.numericMedians.floorNumber,
    prep.numericMedians.totalFloors
  );
  if (floorParsed.usedFallback) {
    usedDefaultsForMissing.push(`Floor level (defaulted to ${floorParsed.floorNumber}/${floorParsed.totalFloors})`);
  }

  const areaTypeNorm = normalizeAreaTypeCategory(input.areaType);
  const areaType = areaTypeNorm || (prep.defaultCategorical.areaType as 'Carpet Area' | 'Super Area');
  if (!areaTypeNorm) {
    usedDefaultsForMissing.push(`Area type (defaulted to ${areaType})`);
  }

  const furnNorm = normalizeFurnishingCategory(input.furnishingStatus);
  const furnishingStatus =
    furnNorm || (prep.defaultCategorical.furnishingStatus as 'Furnished' | 'Semi-Furnished' | 'Unfurnished');
  if (!furnNorm) {
    usedDefaultsForMissing.push(`Furnishing (defaulted to ${furnishingStatus})`);
  }

  const tenantNorm = normalizeTenantCategory(input.tenantPreferred);
  const tenantPreferred =
    tenantNorm || (prep.defaultCategorical.tenantPreferred as 'Bachelors' | 'Family' | 'Bachelors/Family');

  const contactNorm = normalizeContactCategory(input.pointOfContact);
  const pointOfContact =
    contactNorm || (prep.defaultCategorical.pointOfContact as 'Contact Agent' | 'Contact Owner');

  const localityLookup =
    overrideLocalityLookup ||
    lookupLocalityPriorFromMaps(
      input.locality,
      prep.localityStats,
      prep.tokenLocalityStats,
      prep.globalTrainMeanLogRent,
      prep.localitySmoothingM
    );

  if (!localityLookup.matched) {
    usedDefaultsForMissing.push('Locality prior (unseen locality -> Bengaluru baseline)');
  }

  const floorRatio = Math.max(
    -0.5,
    Math.min(1, floorParsed.floorNumber / Math.max(1, floorParsed.totalFloors))
  );

  const vector = [
    bhk,
    sizeSqFt,
    Math.log(Math.max(100, sizeSqFt)),
    bathroom,
    sizeSqFt / Math.max(1, bhk),
    bathroom / Math.max(1, bhk),
    floorParsed.floorNumber,
    floorParsed.totalFloors,
    floorRatio,
    localityLookup.targetPrior,
    localityLookup.logFreq,
    areaType === 'Carpet Area' ? 1 : 0,
    furnishingStatus === 'Furnished' ? 1 : 0,
    furnishingStatus === 'Semi-Furnished' ? 1 : 0,
    furnishingStatus === 'Unfurnished' ? 1 : 0,
    tenantPreferred === 'Bachelors' ? 1 : 0,
    tenantPreferred === 'Family' ? 1 : 0,
    pointOfContact === 'Contact Agent' ? 1 : 0,
    bhk >= 3 && sizeSqFt >= 1800 ? 1 : 0,
  ];

  return {
    vector,
    resolvedValues: {
      bhk,
      sizeSqFt,
      bathroom,
      floorNumber: floorParsed.floorNumber,
      totalFloors: floorParsed.totalFloors,
      areaType,
      furnishingStatus,
      tenantPreferred,
      pointOfContact,
      localityMatched: localityLookup.matched,
      localityMatchLabel: localityLookup.matchLabel,
    },
    usedDefaultsForMissing,
  };
}

export function predictCompactTree(tree: CompactTree, x: number[]): number {
  let idx = 0;
  while (idx >= 0 && idx < tree.length) {
    const node = tree[idx];
    if (node.f === -1) {
      return node.v;
    }
    idx = x[node.f] <= node.v ? node.l : node.r;
  }
  return 0;
}

export function predictRandomForestLog(trees: CompactTree[], x: number[]): {
  meanLog: number;
  p10Log: number;
  p90Log: number;
} {
  const preds: number[] = new Array(trees.length);
  let sum = 0;
  for (let i = 0; i < trees.length; i++) {
    const val = predictCompactTree(trees[i], x);
    preds[i] = val;
    sum += val;
  }
  preds.sort((a, b) => a - b);
  const p10Idx = Math.max(0, Math.min(preds.length - 1, Math.floor(preds.length * 0.1)));
  const p90Idx = Math.max(0, Math.min(preds.length - 1, Math.ceil(preds.length * 0.9) - 1));
  return {
    meanLog: sum / Math.max(1, trees.length),
    p10Log: preds[p10Idx] ?? 0,
    p90Log: preds[p90Idx] ?? 0,
  };
}

export function predictLinearLog(
  linear: TrainedRentModelArtifact['linearRegression'],
  prep: TrainedRentModelArtifact['preprocessing'],
  x: number[]
): number {
  let y = linear.intercept;
  for (let i = 0; i < linear.weights.length; i++) {
    const std = prep.scalerStds[i] > 1e-8 ? prep.scalerStds[i] : 1;
    const z = (x[i] - prep.scalerMeans[i]) / std;
    y += linear.weights[i] * z;
  }
  return y;
}

export function predictGradientBoostingLog(
  gb: TrainedRentModelArtifact['gradientBoosting'],
  x: number[]
): number {
  let y = gb.baseLogPrediction;
  for (let i = 0; i < gb.trees.length; i++) {
    y += gb.learningRate * predictCompactTree(gb.trees[i], x);
  }
  return y;
}

export function logPredToInr(logVal: number, smearingFactor = 1): number {
  const clamped = Math.max(7.0, Math.min(13.5, logVal));
  const raw = (Math.exp(clamped) - 1) * smearingFactor;
  return Math.max(1500, Math.round(raw / 50) * 50);
}

function computeLocalFeatureContributions(
  artifact: TrainedRentModelArtifact,
  x: number[],
  predictedRent: number,
  resolved: ReturnType<typeof buildFeatureVectorForInput>['resolvedValues']
): LocalFeatureContribution[] {
  const prep = artifact.preprocessing;
  const smearing = prep.duanSmearingFactorRf;

  const baselineInput: RentPredictionInput = {
    bhk: prep.numericMedians.bhk,
    sizeSqFt: prep.numericMedians.sizeSqFt,
    bathrooms: prep.numericMedians.bathroom,
    floor: prep.numericMedians.floorNumber,
    totalFloors: prep.numericMedians.totalFloors,
    areaType: prep.defaultCategorical.areaType,
    furnishingStatus: prep.defaultCategorical.furnishingStatus,
    locality: '',
    tenantPreferred: prep.defaultCategorical.tenantPreferred,
    pointOfContact: prep.defaultCategorical.pointOfContact,
  };
  const baseVec = buildFeatureVectorForInput(baselineInput, prep).vector;

  const groups: Array<{
    label: string;
    indices: number[];
    displayValue: string;
    description: string;
  }> = [
    {
      label: 'Property Size & Scale',
      indices: [1, 2, 4, 18],
      displayValue: `${Math.round(resolved.sizeSqFt)} sq.ft`,
      description: 'Built-up/super area and space per bedroom strongly drive base rent.',
    },
    {
      label: 'BHK & Bathrooms',
      indices: [0, 3, 5, 18],
      displayValue: `${resolved.bhk} BHK · ${resolved.bathroom} Bath`,
      description: 'Bedroom count and bathroom count reflect unit capacity and tier.',
    },
    {
      label: 'Locality Corridor',
      indices: [9, 10],
      displayValue: resolved.localityMatched ? 'Matched in 2022 data' : 'City baseline',
      description: resolved.localityMatchLabel,
    },
    {
      label: 'Furnishing Status',
      indices: [12, 13, 14],
      displayValue: resolved.furnishingStatus,
      description: 'Furnished and semi-furnished homes carry higher rental premiums.',
    },
    {
      label: 'Floor & Building Height',
      indices: [6, 7, 8],
      displayValue: `Floor ${resolved.floorNumber} of ${resolved.totalFloors}`,
      description: 'Multi-storey high-rises and mid-to-upper floors reflect newer society amenities.',
    },
    {
      label: 'Area Type & Contact Channel',
      indices: [11, 15, 16, 17],
      displayValue: `${resolved.areaType} · ${resolved.pointOfContact}`,
      description: 'Carpet vs. Super Area measurement and owner/agent listing channel.',
    },
  ];

  const contributions: LocalFeatureContribution[] = groups.map((g) => {
    const perturbed = [...x];
    for (const idx of g.indices) {
      perturbed[idx] = baseVec[idx];
    }
    const withoutGroup = logPredToInr(
      predictRandomForestLog(artifact.randomForest.trees, perturbed).meanLog,
      smearing
    );
    const impactInr = Math.round((predictedRent - withoutGroup) / 50) * 50;
    const direction: LocalFeatureContribution['direction'] =
      impactInr >= 300 ? 'increases' : impactInr <= -300 ? 'decreases' : 'neutral';

    return {
      featureGroup: g.label,
      displayValue: g.displayValue,
      impactInr,
      direction,
      description: g.description,
    };
  });

  contributions.sort((a, b) => Math.abs(b.impactInr) - Math.abs(a.impactInr));
  return contributions;
}

export function predictRentFromArtifact(
  artifact: TrainedRentModelArtifact,
  input: RentPredictionInput,
  currentMarketBenchmarks?: CurrentMarketBenchmarkRecord[] | null
): RentPredictionResult {
  const { vector, resolvedValues, usedDefaultsForMissing } = buildFeatureVectorForInput(
    input,
    artifact.preprocessing
  );

  const rfLog = predictRandomForestLog(artifact.randomForest.trees, vector);
  const smearing = artifact.preprocessing.duanSmearingFactorRf;
  const predictedRent = logPredToInr(rfLog.meanLog, smearing);

  let intervalLow = logPredToInr(rfLog.p10Log, smearing);
  let intervalHigh = logPredToInr(rfLog.p90Log, smearing);
  if (intervalLow > predictedRent) intervalLow = predictedRent;
  if (intervalHigh < predictedRent) intervalHigh = predictedRent;

  const actualRent =
    typeof input.actualRent === 'number' && Number.isFinite(input.actualRent) && input.actualRent > 0
      ? Math.round(input.actualRent)
      : null;

  let differenceAmount: number | null = null;
  let differencePercent: number | null = null;
  let valuationStatus: RentPredictionResult['valuationStatus'] = 'no_actual_rent';
  let valuationLabel = 'No asking rent supplied for comparison';

  if (actualRent !== null) {
    differenceAmount = actualRent - predictedRent;
    differencePercent = Number(((differenceAmount / Math.max(1, predictedRent)) * 100).toFixed(1));
    if (actualRent < intervalLow || differencePercent <= -12) {
      valuationStatus = 'below_estimate';
      valuationLabel = `Asking rent is ${Math.abs(differencePercent).toFixed(1)}% below ML estimate`;
    } else if (actualRent > intervalHigh || differencePercent >= 12) {
      valuationStatus = 'above_estimate';
      valuationLabel = `Asking rent is ${differencePercent.toFixed(1)}% above ML estimate`;
    } else {
      valuationStatus = 'near_estimate';
      valuationLabel = 'Asking rent aligns closely with ML prediction range';
    }
  }

  const normalizedCat = (input.category || 'Residential').trim().toLowerCase();
  const isDirectResidential = !input.category || normalizedCat === 'residential';
  const domainApplicability: RentDomainApplicability = isDirectResidential
    ? 'direct_residential'
    : 'non_residential_reference';
  const domainNote = isDirectResidential
    ? 'Direct domain match: trained on Bengaluru 1–4 BHK residential rental apartments and houses.'
    : `Domain caveat: this listing is categorized as "${input.category}", whereas the historical 2022 ML dataset only contains residential BHK listings. Use the estimate strictly as a size-and-locality baseline rather than a PG/commercial market quote.`;

  const topFeatureContributions = computeLocalFeatureContributions(
    artifact,
    vector,
    predictedRent,
    resolvedValues
  );

  const currentMarketBenchmark =
    isDirectResidential && currentMarketBenchmarks && currentMarketBenchmarks.length > 0
      ? buildPropertyCurrentMarketBenchmark({
          benchmarks: currentMarketBenchmarks,
          locality: input.locality,
          bhk: resolvedValues.bhk,
          mlPredictedRent: predictedRent,
          actualRent,
        })
      : null;

  return {
    predictedRent,
    predictionInterval: {
      low: intervalLow,
      high: intervalHigh,
      method: `Random Forest tree-ensemble P10–P90 quantile spread across ${artifact.randomForest.numTrees} decision trees`,
    },
    actualRent,
    differenceAmount,
    differencePercent,
    valuationStatus,
    valuationLabel,
    domainApplicability,
    domainNote,
    localityMatchedInTraining: resolvedValues.localityMatched,
    localityMatchLabel: resolvedValues.localityMatchLabel,
    usedDefaultsForMissing,
    topFeatureContributions,
    modelName: artifact.evaluationMetrics.primary.modelName,
    modelMetrics: artifact.evaluationMetrics.primary,
    modelComparison: artifact.evaluationMetrics.comparison,
    globalFeatureImportances: artifact.featureImportances,
    datasetInfo: {
      totalRecords: artifact.datasetMetadata.totalCleanedRows,
      trainCount: artifact.split.trainCount,
      testCount: artifact.split.testCount,
      dateRange: artifact.datasetMetadata.dateRange,
    },
    currentMarketBenchmark,
    disclaimer: artifact.disclaimer,
  };
}
