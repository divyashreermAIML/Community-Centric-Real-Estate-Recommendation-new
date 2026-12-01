/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type MarketDataType = 'aggregate_market_data' | 'individual_listing';

export interface Historical2022BaselineRef {
  medianRentInr: number | null;
  sampleCount: number;
  scope: 'locality_and_bhk' | 'citywide_bhk' | 'unavailable';
  scopeLabel: string;
}

export interface CurrentMarketBenchmarkRecord {
  id: string;
  sourceName: string;
  sourceUrl: string;
  sourceFileUrl: string;
  sourceLicense: string;
  dataType: MarketDataType;
  city: string;
  locality: string;
  sourceAreaId: number | null;
  bhkLabel: string; // e.g. '1RK', '1BHK', '2BHK', '3BHK', '4BHK'
  bhkNum: number; // 0 for 1RK, 1..4 for BHK
  medianRentInr: number;
  p25RentInr: number;
  p75RentInr: number;
  listingsCount: number;
  asOfDate: string; // YYYY-MM-DD
  importedAt: string; // ISO timestamp
  isLatestForMarket: boolean;
  historical2022Baseline?: Historical2022BaselineRef;
}

export interface CurrentMarketFreshness {
  status: 'current' | 'stale_snapshot' | 'unavailable';
  liveIndexRowsCount: number;
  historySnapshotRowsCount: number;
  latestAsOfDate: string | null;
  earliestAsOfDate: string | null;
  daysSinceLatestSnapshot: number | null;
  warningMessage: string | null;
}

export interface CurrentMarketSummaryResponse {
  sourceName: string;
  sourceUrl: string;
  liveIndexUrl: string;
  historyCsvUrl: string;
  sourceLicense: string;
  attributionCredit: string;
  dataType: MarketDataType;
  dataTypeLabel: string;
  importedAt: string;
  storageMode: 'supabase-postgres' | 'verified-local-dataset';
  supabaseTableReady: boolean;
  supabaseRowCount?: number;
  freshness: CurrentMarketFreshness;
  validationStats: {
    totalRowsChecked: number;
    validSnapshotRows: number;
    latestMarketsCount: number;
    coveredLocalitiesCount: number;
    duplicatesRemoved: number;
    invalidRowsRejected: number;
    coveredLocalities: string[];
    coveredBhkConfigs: string[];
  };
  latestBenchmarks: CurrentMarketBenchmarkRecord[];
  dailyHistory?: Array<{
    snapshotDate: string;
    locality: string;
    bhkLabel: string;
    medianRentInr: number;
    p25RentInr: number;
    p75RentInr: number;
    listingsCount: number;
  }>;
  disclaimer: string;
}

export interface PropertyCurrentMarketBenchmark {
  matched: boolean;
  locality: string;
  bhkLabel: string;
  medianRentInr: number;
  p25RentInr: number;
  p75RentInr: number;
  listingsCount: number;
  asOfDate: string;
  daysSinceSnapshot: number | null;
  isStaleSnapshot: boolean;
  staleNotice: string | null;
  sourceName: string;
  sourceUrl: string;
  sourceLicense: string;
  dataType: MarketDataType;
  mlEstimateVsCurrentDiffInr: number | null;
  mlEstimateVsCurrentDiffPercent: number | null;
  askingVsCurrentDiffInr: number | null;
  askingVsCurrentDiffPercent: number | null;
  askingVsCurrentBand: 'below_market_iqr' | 'within_market_iqr' | 'above_market_iqr' | 'no_asking_rent';
  askingVsCurrentLabel: string;
  historical2022Baseline?: Historical2022BaselineRef;
  summaryText: string;
}

function cleanAreaToken(raw?: string | null): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[,;.\s]+$/g, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ');
}

export function normalizeBhkToLabel(bhk?: number | string | null): string | null {
  if (typeof bhk === 'number' && Number.isFinite(bhk)) {
    const rounded = Math.round(bhk);
    if (rounded === 0) return '1RK';
    if (rounded >= 1 && rounded <= 6) return `${rounded}BHK`;
    return null;
  }
  const raw = String(bhk || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!raw) return null;
  if (raw === '1RK' || raw === 'RK' || raw === 'STUDIO') return '1RK';
  const match = raw.match(/(\d+)\s*BHK/i) || raw.match(/^(\d+)$/);
  if (match) {
    const n = Number(match[1]);
    if (n === 0) return '1RK';
    if (n >= 1 && n <= 6) return `${n}BHK`;
  }
  return null;
}

export function bhkLabelToNumber(label: string): number {
  const upper = label.trim().toUpperCase();
  if (upper === '1RK') return 0;
  const m = upper.match(/(\d+)/);
  return m ? Number(m[1]) : 1;
}

export function computeDaysBetweenIsoDates(olderIso: string, newerIso: string): number | null {
  const t1 = Date.parse(`${olderIso.slice(0, 10)}T00:00:00Z`);
  const t2 = Date.parse(`${newerIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.max(0, Math.round((t2 - t1) / (24 * 60 * 60 * 1000)));
}

export function findMatchingCurrentMarketBenchmark(
  benchmarks: CurrentMarketBenchmarkRecord[] | undefined | null,
  locality: string | null | undefined,
  bhk: number | string | null | undefined
): CurrentMarketBenchmarkRecord | null {
  if (!benchmarks || benchmarks.length === 0) return null;
  const targetBhk = normalizeBhkToLabel(bhk);
  const normLocality = cleanAreaToken(locality);
  if (!targetBhk || !normLocality) return null;

  // 1. Exact locality + BHK match
  const exact = benchmarks.find(
    (b) => cleanAreaToken(b.locality) === normLocality && b.bhkLabel.toUpperCase() === targetBhk
  );
  if (exact) return exact;

  // 2. Corridor/substring match (e.g. "4th Block, Koramangala" -> "Koramangala", "HSR Layout Sector 2" -> "HSR Layout")
  const substringMatch = benchmarks.find((b) => {
    const benchLoc = cleanAreaToken(b.locality);
    return (
      b.bhkLabel.toUpperCase() === targetBhk &&
      benchLoc.length >= 4 &&
      (normLocality.includes(benchLoc) || benchLoc.includes(normLocality))
    );
  });
  return substringMatch || null;
}

export function buildPropertyCurrentMarketBenchmark(params: {
  benchmarks: CurrentMarketBenchmarkRecord[] | undefined | null;
  locality: string | null | undefined;
  bhk: number | string | null | undefined;
  mlPredictedRent?: number | null;
  actualRent?: number | null;
  referenceDateIso?: string;
}): PropertyCurrentMarketBenchmark | null {
  const match = findMatchingCurrentMarketBenchmark(params.benchmarks, params.locality, params.bhk);
  if (!match) return null;

  const refDate = params.referenceDateIso || new Date().toISOString().slice(0, 10);
  const daysSinceSnapshot = computeDaysBetweenIsoDates(match.asOfDate, refDate);
  const isStaleSnapshot = daysSinceSnapshot !== null && daysSinceSnapshot > 14;
  const staleNotice = isStaleSnapshot
    ? `Latest RentWise snapshot for ${match.locality} ${match.bhkLabel} is from ${match.asOfDate} (${daysSinceSnapshot} days old; live index currently paused).`
    : null;

  const mlPred =
    typeof params.mlPredictedRent === 'number' && Number.isFinite(params.mlPredictedRent) && params.mlPredictedRent > 0
      ? params.mlPredictedRent
      : null;
  const mlEstimateVsCurrentDiffInr =
    mlPred !== null ? Math.round(match.medianRentInr - mlPred) : null;
  const mlEstimateVsCurrentDiffPercent =
    mlPred !== null && mlEstimateVsCurrentDiffInr !== null
      ? Number(((mlEstimateVsCurrentDiffInr / mlPred) * 100).toFixed(1))
      : null;

  const actualRent =
    typeof params.actualRent === 'number' && Number.isFinite(params.actualRent) && params.actualRent > 0
      ? Math.round(params.actualRent)
      : null;

  let askingVsCurrentDiffInr: number | null = null;
  let askingVsCurrentDiffPercent: number | null = null;
  let askingVsCurrentBand: PropertyCurrentMarketBenchmark['askingVsCurrentBand'] = 'no_asking_rent';
  let askingVsCurrentLabel = 'No asking rent provided for current market comparison';

  if (actualRent !== null) {
    askingVsCurrentDiffInr = actualRent - match.medianRentInr;
    askingVsCurrentDiffPercent = Number(
      ((askingVsCurrentDiffInr / Math.max(1, match.medianRentInr)) * 100).toFixed(1)
    );
    if (actualRent < match.p25RentInr) {
      askingVsCurrentBand = 'below_market_iqr';
      askingVsCurrentLabel = `Below recent ${match.locality} ${match.bhkLabel} P25 (₹${match.p25RentInr.toLocaleString('en-IN')})`;
    } else if (actualRent > match.p75RentInr) {
      askingVsCurrentBand = 'above_market_iqr';
      askingVsCurrentLabel = `Above recent ${match.locality} ${match.bhkLabel} P75 (₹${match.p75RentInr.toLocaleString('en-IN')})`;
    } else {
      askingVsCurrentBand = 'within_market_iqr';
      askingVsCurrentLabel = `Within recent ${match.locality} ${match.bhkLabel} market IQR (₹${match.p25RentInr.toLocaleString('en-IN')}–₹${match.p75RentInr.toLocaleString('en-IN')})`;
    }
  }

  const summaryText = `${match.sourceName} (${match.asOfDate}, n=${match.listingsCount} active listings at snapshot): Median ₹${match.medianRentInr.toLocaleString('en-IN')}/mo (IQR ₹${match.p25RentInr.toLocaleString('en-IN')}–₹${match.p75RentInr.toLocaleString('en-IN')}).${
    actualRent !== null ? ` ${askingVsCurrentLabel}.` : ''
  }`;

  return {
    matched: true,
    locality: match.locality,
    bhkLabel: match.bhkLabel,
    medianRentInr: match.medianRentInr,
    p25RentInr: match.p25RentInr,
    p75RentInr: match.p75RentInr,
    listingsCount: match.listingsCount,
    asOfDate: match.asOfDate,
    daysSinceSnapshot,
    isStaleSnapshot,
    staleNotice,
    sourceName: match.sourceName,
    sourceUrl: match.sourceUrl,
    sourceLicense: match.sourceLicense,
    dataType: match.dataType,
    mlEstimateVsCurrentDiffInr,
    mlEstimateVsCurrentDiffPercent,
    askingVsCurrentDiffInr,
    askingVsCurrentDiffPercent,
    askingVsCurrentBand,
    askingVsCurrentLabel,
    historical2022Baseline: match.historical2022Baseline,
    summaryText,
  };
}
