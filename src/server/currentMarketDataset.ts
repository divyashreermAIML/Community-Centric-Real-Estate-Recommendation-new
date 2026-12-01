/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import {
  parseCsvRfc4180,
  processBengaluruDataset,
  resolveSafeWorkspacePath,
  type BengaluruRentRow,
} from './bengaluruDataset.ts';
import {
  bhkLabelToNumber,
  computeDaysBetweenIsoDates,
  normalizeBhkToLabel,
  type CurrentMarketBenchmarkRecord,
  type CurrentMarketFreshness,
  type CurrentMarketSummaryResponse,
  type Historical2022BaselineRef,
} from '../utils/currentMarketBenchmark.ts';
import { getSupabaseAdmin } from './supabaseClient.ts';

export const RENTWISE_SOURCE_NAME = 'RentWise Bangalore Rent Index';
export const RENTWISE_SOURCE_URL = 'https://rentwise.devshipit.com/data';
export const RENTWISE_LIVE_INDEX_CSV_URL = 'https://rentwise.devshipit.com/data/rent-index.csv';
export const RENTWISE_HISTORY_CSV_URL = 'https://rentwise.devshipit.com/data/rent-history.csv';
export const RENTWISE_LICENSE = 'CC BY 4.0';
export const RENTWISE_ATTRIBUTION = 'Source: RentWise Bangalore Rent Index (rentwise.devshipit.com)';

export const DEFAULT_CURRENT_MARKET_JSON_RELATIVE = 'data/rentwise_bengaluru_current_market.json';
export const DEFAULT_CURRENT_MARKET_CSV_RELATIVE = 'data/rentwise_rent_history.csv';

const ALLOWED_RENTWISE_HOSTS = new Set(['rentwise.devshipit.com']);

function assertAllowlistedHttpsUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_RENTWISE_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked unverified external host: ${rawUrl}`);
  }
  return parsed;
}

function medianRounded(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function buildHistorical2022Index(rows: BengaluruRentRow[]) {
  const byLocalityBhk = new Map<string, number[]>();
  const byBhk = new Map<number, number[]>();

  for (const r of rows) {
    const loc = r.areaLocality.trim().toLowerCase();
    const key = `${loc}|${r.bhk}`;
    const arr = byLocalityBhk.get(key) || [];
    arr.push(r.rent);
    byLocalityBhk.set(key, arr);

    const bhkArr = byBhk.get(r.bhk) || [];
    bhkArr.push(r.rent);
    byBhk.set(r.bhk, bhkArr);
  }

  return { byLocalityBhk, byBhk };
}

function resolveHistorical2022Baseline(
  locality: string,
  bhkNum: number,
  index: ReturnType<typeof buildHistorical2022Index>
): Historical2022BaselineRef {
  const effectiveBhk = bhkNum === 0 ? 1 : bhkNum;
  const normLoc = locality.trim().toLowerCase();

  // Exact or substring locality + BHK match in 2022 Bengaluru dataset
  const exact = index.byLocalityBhk.get(`${normLoc}|${effectiveBhk}`);
  if (exact && exact.length >= 2) {
    return {
      medianRentInr: medianRounded(exact),
      sampleCount: exact.length,
      scope: 'locality_and_bhk',
      scopeLabel: `2022 ${locality} ${effectiveBhk} BHK median (n=${exact.length})`,
    };
  }

  // Substring corridor match in 2022 records
  const corridorRents: number[] = [];
  for (const [k, rents] of index.byLocalityBhk.entries()) {
    const [histLoc, histBhkStr] = k.split('|');
    if (Number(histBhkStr) !== effectiveBhk) continue;
    if (histLoc.includes(normLoc) || normLoc.includes(histLoc)) {
      corridorRents.push(...rents);
    }
  }
  if (corridorRents.length >= 2) {
    return {
      medianRentInr: medianRounded(corridorRents),
      sampleCount: corridorRents.length,
      scope: 'locality_and_bhk',
      scopeLabel: `2022 ${locality} corridor ${effectiveBhk} BHK median (n=${corridorRents.length})`,
    };
  }

  const cityBhk = index.byBhk.get(effectiveBhk);
  if (cityBhk && cityBhk.length > 0) {
    return {
      medianRentInr: medianRounded(cityBhk),
      sampleCount: cityBhk.length,
      scope: 'citywide_bhk',
      scopeLabel: `2022 Bengaluru-wide ${effectiveBhk} BHK median (n=${cityBhk.length}; locality sample < 2)`,
    };
  }

  return {
    medianRentInr: null,
    sampleCount: 0,
    scope: 'unavailable',
    scopeLabel: 'No 2022 baseline available for this configuration',
  };
}

export interface ParsedRentWiseValidationResult {
  allSnapshots: CurrentMarketBenchmarkRecord[];
  latestBenchmarks: CurrentMarketBenchmarkRecord[];
  liveIndexRowsCount: number;
  duplicatesRemoved: number;
  invalidRowsRejected: number;
  totalRowsChecked: number;
  earliestAsOfDate: string | null;
  latestAsOfDate: string | null;
}

export function validateAndParseRentWiseCsvs(params: {
  liveIndexCsvText: string;
  historyCsvText: string;
  importedAtIso?: string;
}): ParsedRentWiseValidationResult {
  const importedAt = params.importedAtIso || new Date().toISOString();
  const liveParsed = parseCsvRfc4180(params.liveIndexCsvText);
  const histParsed = parseCsvRfc4180(params.historyCsvText);

  const histIndex = buildHistorical2022Index(
    processBengaluruDataset({ writeCleanedCsv: false }).cleanedRows
  );

  const liveRows = liveParsed.length > 1
    ? liveParsed.slice(1).filter((r) => r.some((c) => c.trim() !== ''))
    : [];
  const historyRows = histParsed.length > 1
    ? histParsed.slice(1).filter((r) => r.some((c) => c.trim() !== ''))
    : [];

  let duplicatesRemoved = 0;
  let invalidRowsRejected = 0;
  let totalRowsChecked = 0;
  const seenKeys = new Set<string>();
  const validRecords: CurrentMarketBenchmarkRecord[] = [];

  const ingestRows = (
    rows: string[][],
    kind: 'live_index' | 'daily_history',
    sourceFileUrl: string
  ) => {
    for (const cells of rows) {
      totalRowsChecked += 1;
      if (cells.length < 8) {
        invalidRowsRejected += 1;
        continue;
      }

      const rawDate = kind === 'live_index' ? cells[7]?.trim() : cells[0]?.trim();
      const locality = (kind === 'live_index' ? cells[0] : cells[1] || '').trim().replace(/\s+/g, ' ');
      const areaIdNum = Number((kind === 'live_index' ? cells[1] : cells[2] || '').trim());
      const bhkRaw = (kind === 'live_index' ? cells[2] : cells[3] || '').trim();
      const medianNum = Number((kind === 'live_index' ? cells[3] : cells[4] || '').trim());
      const p25Num = Number((kind === 'live_index' ? cells[4] : cells[5] || '').trim());
      const p75Num = Number((kind === 'live_index' ? cells[5] : cells[6] || '').trim());
      const listingsNum = Number((kind === 'live_index' ? cells[6] : cells[7] || '').trim());

      const bhkLabel = normalizeBhkToLabel(bhkRaw);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ||
        !locality ||
        locality.length < 2 ||
        !bhkLabel ||
        !Number.isFinite(medianNum) ||
        medianNum <= 0 ||
        !Number.isFinite(p25Num) ||
        p25Num <= 0 ||
        !Number.isFinite(p75Num) ||
        p75Num <= 0 ||
        p25Num > medianNum ||
        medianNum > p75Num ||
        !Number.isInteger(listingsNum) ||
        listingsNum <= 0
      ) {
        invalidRowsRejected += 1;
        continue;
      }

      const dedupeKey = `${locality.toLowerCase()}|${bhkLabel}|${rawDate}`;
      if (seenKeys.has(dedupeKey)) {
        duplicatesRemoved += 1;
        continue;
      }
      seenKeys.add(dedupeKey);

      const bhkNum = bhkLabelToNumber(bhkLabel);
      const slug = locality
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const id = `RENTWISE-BLR-${rawDate}-${slug}-${bhkLabel}`;

      validRecords.push({
        id,
        sourceName: RENTWISE_SOURCE_NAME,
        sourceUrl: RENTWISE_SOURCE_URL,
        sourceFileUrl,
        sourceLicense: RENTWISE_LICENSE,
        dataType: 'aggregate_market_data',
        city: 'Bengaluru',
        locality,
        sourceAreaId: Number.isInteger(areaIdNum) ? areaIdNum : null,
        bhkLabel,
        bhkNum,
        medianRentInr: Math.round(medianNum),
        p25RentInr: Math.round(p25Num),
        p75RentInr: Math.round(p75Num),
        listingsCount: listingsNum,
        asOfDate: rawDate,
        importedAt,
        isLatestForMarket: false,
        historical2022Baseline: resolveHistorical2022Baseline(locality, bhkNum, histIndex),
      });
    }
  };

  // Prefer live index rows first if present, then backfill/track daily snapshots
  ingestRows(liveRows, 'live_index', RENTWISE_LIVE_INDEX_CSV_URL);
  ingestRows(historyRows, 'daily_history', RENTWISE_HISTORY_CSV_URL);

  // Mark latest snapshot per (locality, bhkLabel)
  const latestMap = new Map<string, CurrentMarketBenchmarkRecord>();
  for (const rec of validRecords) {
    const key = `${rec.locality.toLowerCase()}|${rec.bhkLabel}`;
    const existing = latestMap.get(key);
    if (!existing || rec.asOfDate > existing.asOfDate) {
      latestMap.set(key, rec);
    }
  }
  const latestIds = new Set(Array.from(latestMap.values()).map((r) => r.id));
  for (const rec of validRecords) {
    rec.isLatestForMarket = latestIds.has(rec.id);
  }

  const latestBenchmarks = validRecords
    .filter((r) => r.isLatestForMarket)
    .sort(
      (a, b) =>
        a.locality.localeCompare(b.locality) ||
        a.bhkNum - b.bhkNum ||
        b.asOfDate.localeCompare(a.asOfDate)
    );

  const sortedDates = validRecords.map((r) => r.asOfDate).sort();

  return {
    allSnapshots: validRecords,
    latestBenchmarks,
    liveIndexRowsCount: liveRows.length,
    duplicatesRemoved,
    invalidRowsRejected,
    totalRowsChecked,
    earliestAsOfDate: sortedDates[0] || null,
    latestAsOfDate: sortedDates[sortedDates.length - 1] || null,
  };
}

export function buildFreshnessStatus(params: {
  liveIndexRowsCount: number;
  historySnapshotRowsCount: number;
  earliestAsOfDate: string | null;
  latestAsOfDate: string | null;
  referenceDateIso?: string;
}): CurrentMarketFreshness {
  const refDate = params.referenceDateIso || new Date().toISOString().slice(0, 10);
  const daysSince = params.latestAsOfDate
    ? computeDaysBetweenIsoDates(params.latestAsOfDate, refDate)
    : null;

  if (!params.latestAsOfDate || params.historySnapshotRowsCount === 0) {
    return {
      status: 'unavailable',
      liveIndexRowsCount: params.liveIndexRowsCount,
      historySnapshotRowsCount: params.historySnapshotRowsCount,
      latestAsOfDate: null,
      earliestAsOfDate: null,
      daysSinceLatestSnapshot: null,
      warningMessage:
        'Current rental market records are currently unavailable from the verified source.',
    };
  }

  if (params.liveIndexRowsCount === 0 || (daysSince !== null && daysSince > 14)) {
    return {
      status: 'stale_snapshot',
      liveIndexRowsCount: params.liveIndexRowsCount,
      historySnapshotRowsCount: params.historySnapshotRowsCount,
      latestAsOfDate: params.latestAsOfDate,
      earliestAsOfDate: params.earliestAsOfDate,
      daysSinceLatestSnapshot: daysSince,
      warningMessage: `RentWise live index currently lists ${params.liveIndexRowsCount} active markets. Displaying the latest verified daily market snapshots (${params.earliestAsOfDate} to ${params.latestAsOfDate}; latest snapshot is ${daysSince ?? '?'} days old). Figures represent aggregate asking-rent statistics (median, P25–P75, listing count) and not live individual unit availability.`,
    };
  }

  return {
    status: 'current',
    liveIndexRowsCount: params.liveIndexRowsCount,
    historySnapshotRowsCount: params.historySnapshotRowsCount,
    latestAsOfDate: params.latestAsOfDate,
    earliestAsOfDate: params.earliestAsOfDate,
    daysSinceLatestSnapshot: daysSince,
    warningMessage: null,
  };
}

async function tryBootstrapCurrentMarketTable(): Promise<boolean> {
  const pgUrl = process.env.DATABASE_URL?.trim() || process.env.SUPABASE_DB_URL?.trim() || '';
  if (!pgUrl) return false;
  const sqlPath = resolveSafeWorkspacePath('supabase/migrations/002_current_rental_market.sql');
  if (!fs.existsSync(sqlPath)) return false;

  const sql = fs.readFileSync(sqlPath, 'utf8');
  const isLocalPg = pgUrl.includes('localhost') || pgUrl.includes('127.0.0.1');
  const { Pool } = pg;
  const pool = new Pool({
    connectionString: pgUrl,
    max: 2,
    connectionTimeoutMillis: 8_000,
    ssl: isLocalPg ? false : { rejectUnauthorized: false },
  });

  try {
    await pool.query(sql);
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

export async function syncCurrentMarketRecordsToSupabase(
  records: CurrentMarketBenchmarkRecord[]
): Promise<{ synced: boolean; upsertedCount: number; reason?: string }> {
  const client = getSupabaseAdmin();
  if (!client) {
    return { synced: false, upsertedCount: 0, reason: 'Supabase admin client unavailable.' };
  }

  let tableCheck = await client.from('current_rental_market_benchmarks').select('id').limit(1);
  if (tableCheck.error) {
    const bootstrapped = await tryBootstrapCurrentMarketTable();
    if (bootstrapped) {
      tableCheck = await client.from('current_rental_market_benchmarks').select('id').limit(1);
    }
  }

  if (tableCheck.error) {
    return {
      synced: false,
      upsertedCount: 0,
      reason: `Supabase table current_rental_market_benchmarks not ready (${tableCheck.error.message}). Run supabase/migrations/002_current_rental_market.sql.`,
    };
  }

  // Upsert in safe parameterized batches of 200
  const batchSize = 200;
  let upsertedCount = 0;
  for (let i = 0; i < records.length; i += batchSize) {
    const slice = records.slice(i, i + batchSize).map((r) => ({
      id: r.id,
      source_name: r.sourceName,
      source_url: r.sourceUrl,
      source_file_url: r.sourceFileUrl,
      source_license: r.sourceLicense,
      data_type: r.dataType,
      city: r.city,
      locality: r.locality,
      source_area_id: r.sourceAreaId,
      bhk_label: r.bhkLabel,
      bhk_num: r.bhkNum,
      median_rent_inr: r.medianRentInr,
      p25_rent_inr: r.p25RentInr,
      p75_rent_inr: r.p75RentInr,
      listings_count: r.listingsCount,
      as_of_date: r.asOfDate,
      imported_at: r.importedAt,
      is_latest_for_market: r.isLatestForMarket,
    }));

    const { error } = await client
      .from('current_rental_market_benchmarks')
      .upsert(slice, { onConflict: 'id' });

    if (error) {
      return {
        synced: false,
        upsertedCount,
        reason: `Supabase upsert failed: ${error.message}`,
      };
    }
    upsertedCount += slice.length;
  }

  return { synced: true, upsertedCount };
}

let cachedSummary: CurrentMarketSummaryResponse | null = null;

export async function fetchAndImportRentWiseCurrentMarket(options?: {
  syncSupabase?: boolean;
}): Promise<CurrentMarketSummaryResponse> {
  const liveUrl = assertAllowlistedHttpsUrl(RENTWISE_LIVE_INDEX_CSV_URL);
  const histUrl = assertAllowlistedHttpsUrl(RENTWISE_HISTORY_CSV_URL);

  const [liveRes, histRes] = await Promise.all([
    fetch(liveUrl.toString(), { headers: { Accept: 'text/csv' } }),
    fetch(histUrl.toString(), { headers: { Accept: 'text/csv' } }),
  ]);

  if (!histRes.ok) {
    throw new Error(`Failed downloading RentWise history CSV (HTTP ${histRes.status}).`);
  }

  const liveCsvText = liveRes.ok ? await liveRes.text() : '';
  const historyCsvText = await histRes.text();
  const importedAt = new Date().toISOString();

  const parsed = validateAndParseRentWiseCsvs({
    liveIndexCsvText: liveCsvText,
    historyCsvText,
    importedAtIso: importedAt,
  });

  // Persist verified CSV snapshot and structured JSON artifact atomically inside workspace data/
  const csvOutPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_CSV_RELATIVE);
  const jsonOutPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_JSON_RELATIVE);
  fs.mkdirSync(path.dirname(csvOutPath), { recursive: true });
  fs.writeFileSync(`${csvOutPath}.tmp`, historyCsvText, 'utf8');
  fs.renameSync(`${csvOutPath}.tmp`, csvOutPath);

  let storageMode: CurrentMarketSummaryResponse['storageMode'] = 'verified-local-dataset';
  let supabaseTableReady = false;
  if (options?.syncSupabase !== false) {
    const syncRes = await syncCurrentMarketRecordsToSupabase(parsed.allSnapshots);
    if (syncRes.synced) {
      storageMode = 'supabase-postgres';
      supabaseTableReady = true;
    }
  }

  const coveredLocalities = Array.from(
    new Set(parsed.latestBenchmarks.map((b) => b.locality))
  ).sort();
  const coveredBhkConfigs = Array.from(
    new Set(parsed.latestBenchmarks.map((b) => b.bhkLabel))
  ).sort((a, b) => bhkLabelToNumber(a) - bhkLabelToNumber(b));

  const freshness = buildFreshnessStatus({
    liveIndexRowsCount: parsed.liveIndexRowsCount,
    historySnapshotRowsCount: parsed.allSnapshots.length,
    earliestAsOfDate: parsed.earliestAsOfDate,
    latestAsOfDate: parsed.latestAsOfDate,
  });

  const summary: CurrentMarketSummaryResponse = {
    sourceName: RENTWISE_SOURCE_NAME,
    sourceUrl: RENTWISE_SOURCE_URL,
    liveIndexUrl: RENTWISE_LIVE_INDEX_CSV_URL,
    historyCsvUrl: RENTWISE_HISTORY_CSV_URL,
    sourceLicense: RENTWISE_LICENSE,
    attributionCredit: RENTWISE_ATTRIBUTION,
    dataType: 'aggregate_market_data',
    dataTypeLabel: 'Aggregate Market Data (Median, P25–P75 & Listing Count — No Individual Listings)',
    importedAt,
    storageMode,
    supabaseTableReady,
    freshness,
    validationStats: {
      totalRowsChecked: parsed.totalRowsChecked,
      validSnapshotRows: parsed.allSnapshots.length,
      latestMarketsCount: parsed.latestBenchmarks.length,
      coveredLocalitiesCount: coveredLocalities.length,
      duplicatesRemoved: parsed.duplicatesRemoved,
      invalidRowsRejected: parsed.invalidRowsRejected,
      coveredLocalities,
      coveredBhkConfigs,
    },
    latestBenchmarks: parsed.latestBenchmarks,
    dailyHistory: parsed.allSnapshots.map((s) => ({
      snapshotDate: s.asOfDate,
      locality: s.locality,
      bhkLabel: s.bhkLabel,
      medianRentInr: s.medianRentInr,
      p25RentInr: s.p25RentInr,
      p75RentInr: s.p75RentInr,
      listingsCount: s.listingsCount,
    })),
    disclaimer:
      'Source: RentWise Bangalore Rent Index (rentwise.devshipit.com, CC BY 4.0). Figures reflect aggregate asking-rent distributions across active comparable portal & owner listings at snapshot time (minimum 3 comparable flats per cell) — not signed-lease prices or verified real-time unit availability.',
  };

  fs.writeFileSync(`${jsonOutPath}.tmp`, JSON.stringify(summary), 'utf8');
  fs.renameSync(`${jsonOutPath}.tmp`, jsonOutPath);

  cachedSummary = summary;
  return summary;
}

export function mapSupabaseRowToBenchmarkRecord(
  row: Record<string, any>,
  histIndex?: ReturnType<typeof buildHistorical2022Index>
): CurrentMarketBenchmarkRecord {
  const locality = String(row.locality || '').trim();
  const bhkNum = Number(row.bhk_num ?? 1);
  return {
    id: String(row.id),
    sourceName: String(row.source_name || RENTWISE_SOURCE_NAME),
    sourceUrl: String(row.source_url || RENTWISE_SOURCE_URL),
    sourceFileUrl: String(row.source_file_url || RENTWISE_HISTORY_CSV_URL),
    sourceLicense: String(row.source_license || RENTWISE_LICENSE),
    dataType: row.data_type === 'individual_listing' ? 'individual_listing' : 'aggregate_market_data',
    city: String(row.city || 'Bengaluru'),
    locality,
    sourceAreaId:
      row.source_area_id !== null && row.source_area_id !== undefined
        ? Number(row.source_area_id)
        : null,
    bhkLabel: String(row.bhk_label || normalizeBhkToLabel(bhkNum) || '1BHK'),
    bhkNum,
    medianRentInr: Number(row.median_rent_inr),
    p25RentInr: Number(row.p25_rent_inr),
    p75RentInr: Number(row.p75_rent_inr),
    listingsCount: Number(row.listings_count),
    asOfDate: String(row.as_of_date || '').slice(0, 10),
    importedAt: String(row.imported_at || new Date().toISOString()),
    isLatestForMarket: Boolean(row.is_latest_for_market),
    historical2022Baseline: histIndex
      ? resolveHistorical2022Baseline(locality, bhkNum, histIndex)
      : undefined,
  };
}

async function readCurrentMarketFromSupabase(): Promise<CurrentMarketSummaryResponse | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;

  let { data: rows, error, count } = await client
    .from('current_rental_market_benchmarks')
    .select('*', { count: 'exact' })
    .order('as_of_date', { ascending: true })
    .order('locality', { ascending: true })
    .order('bhk_num', { ascending: true })
    .limit(2000);

  if (error) {
    return null;
  }

  // If table was just created via SQL Editor and is empty, sync validated local snapshots once
  if (!rows || rows.length === 0) {
    const syncRes = await syncStoredCurrentMarketToSupabase();
    if (syncRes.synced && syncRes.upsertedCount > 0) {
      const refetch = await client
        .from('current_rental_market_benchmarks')
        .select('*', { count: 'exact' })
        .order('as_of_date', { ascending: true })
        .order('locality', { ascending: true })
        .order('bhk_num', { ascending: true })
        .limit(2000);
      if (!refetch.error && refetch.data) {
        rows = refetch.data;
        count = refetch.count;
      }
    }
  }

  if (!rows || rows.length === 0) {
    return null;
  }

  const histIndex = buildHistorical2022Index(
    processBengaluruDataset({ writeCleanedCsv: false }).cleanedRows
  );
  const allRecords = rows.map((r) => mapSupabaseRowToBenchmarkRecord(r, histIndex));

  // Derive latestBenchmarks from Supabase rows (preferring is_latest_for_market flag, or latest as_of_date per locality+bhk)
  let latestBenchmarks = allRecords.filter((r) => r.isLatestForMarket);
  if (latestBenchmarks.length === 0) {
    const latestMap = new Map<string, CurrentMarketBenchmarkRecord>();
    for (const rec of allRecords) {
      const key = `${rec.locality.toLowerCase()}|${rec.bhkLabel}`;
      const existing = latestMap.get(key);
      if (!existing || rec.asOfDate > existing.asOfDate) {
        latestMap.set(key, rec);
      }
    }
    latestBenchmarks = Array.from(latestMap.values());
  }
  latestBenchmarks = [...latestBenchmarks].sort(
    (a, b) =>
      a.locality.localeCompare(b.locality) ||
      a.bhkNum - b.bhkNum ||
      b.asOfDate.localeCompare(a.asOfDate)
  );

  const coveredLocalities = Array.from(new Set(latestBenchmarks.map((b) => b.locality))).sort();
  const coveredBhkConfigs = Array.from(new Set(latestBenchmarks.map((b) => b.bhkLabel))).sort(
    (a, b) => bhkLabelToNumber(a) - bhkLabelToNumber(b)
  );
  const sortedDates = allRecords.map((r) => r.asOfDate).filter(Boolean).sort();
  const earliestAsOfDate = sortedDates[0] || null;
  const latestAsOfDate = sortedDates[sortedDates.length - 1] || null;
  const liveIndexRowsCount = allRecords.filter((r) =>
    r.sourceFileUrl.includes('rent-index.csv')
  ).length;

  const freshness = buildFreshnessStatus({
    liveIndexRowsCount,
    historySnapshotRowsCount: allRecords.length,
    earliestAsOfDate,
    latestAsOfDate,
  });

  const latestImportedAt =
    allRecords
      .map((r) => r.importedAt)
      .filter(Boolean)
      .sort()
      .pop() || new Date().toISOString();

  return {
    sourceName: RENTWISE_SOURCE_NAME,
    sourceUrl: RENTWISE_SOURCE_URL,
    liveIndexUrl: RENTWISE_LIVE_INDEX_CSV_URL,
    historyCsvUrl: RENTWISE_HISTORY_CSV_URL,
    sourceLicense: RENTWISE_LICENSE,
    attributionCredit: RENTWISE_ATTRIBUTION,
    dataType: 'aggregate_market_data',
    dataTypeLabel:
      'Aggregate Market Data (Median, P25–P75 & Listing Count — No Individual Listings)',
    importedAt: latestImportedAt,
    storageMode: 'supabase-postgres',
    supabaseTableReady: true,
    supabaseRowCount: typeof count === 'number' ? count : allRecords.length,
    freshness,
    validationStats: {
      totalRowsChecked: allRecords.length,
      validSnapshotRows: allRecords.length,
      latestMarketsCount: latestBenchmarks.length,
      coveredLocalitiesCount: coveredLocalities.length,
      duplicatesRemoved: 0,
      invalidRowsRejected: 0,
      coveredLocalities,
      coveredBhkConfigs,
    },
    latestBenchmarks,
    dailyHistory: allRecords.map((s) => ({
      snapshotDate: s.asOfDate,
      locality: s.locality,
      bhkLabel: s.bhkLabel,
      medianRentInr: s.medianRentInr,
      p25RentInr: s.p25RentInr,
      p75RentInr: s.p75RentInr,
      listingsCount: s.listingsCount,
    })),
    disclaimer:
      'Source: RentWise Bangalore Rent Index (rentwise.devshipit.com, CC BY 4.0). Figures reflect aggregate asking-rent distributions across active comparable portal & owner listings at snapshot time (minimum 3 comparable flats per cell) — not signed-lease prices or verified real-time unit availability.',
  };
}

export async function getCurrentMarketSummary(
  forceReload = false
): Promise<CurrentMarketSummaryResponse> {
  if (cachedSummary && !forceReload && cachedSummary.storageMode === 'supabase-postgres') {
    return {
      ...cachedSummary,
      freshness: buildFreshnessStatus({
        liveIndexRowsCount: cachedSummary.freshness.liveIndexRowsCount,
        historySnapshotRowsCount: cachedSummary.freshness.historySnapshotRowsCount,
        earliestAsOfDate: cachedSummary.freshness.earliestAsOfDate,
        latestAsOfDate: cachedSummary.freshness.latestAsOfDate,
      }),
    };
  }

  // Always prefer reading directly from Supabase when current_rental_market_benchmarks table is ready
  const supabaseSummary = await readCurrentMarketFromSupabase();
  if (supabaseSummary) {
    cachedSummary = supabaseSummary;
    return supabaseSummary;
  }

  if (cachedSummary && !forceReload) {
    // Recompute freshness relative to current clock date
    return {
      ...cachedSummary,
      freshness: buildFreshnessStatus({
        liveIndexRowsCount: cachedSummary.freshness.liveIndexRowsCount,
        historySnapshotRowsCount: cachedSummary.freshness.historySnapshotRowsCount,
        earliestAsOfDate: cachedSummary.freshness.earliestAsOfDate,
        latestAsOfDate: cachedSummary.freshness.latestAsOfDate,
      }),
    };
  }

  const jsonPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_JSON_RELATIVE);
  if (fs.existsSync(jsonPath)) {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as CurrentMarketSummaryResponse;
    const refreshed: CurrentMarketSummaryResponse = {
      ...parsed,
      storageMode: 'verified-local-dataset',
      supabaseTableReady: false,
      supabaseRowCount: 0,
      freshness: buildFreshnessStatus({
        liveIndexRowsCount: parsed.freshness.liveIndexRowsCount,
        historySnapshotRowsCount: parsed.freshness.historySnapshotRowsCount,
        earliestAsOfDate: parsed.freshness.earliestAsOfDate,
        latestAsOfDate: parsed.freshness.latestAsOfDate,
      }),
    };
    cachedSummary = refreshed;
    return refreshed;
  }

  // Fallback to verified local CSV if present, otherwise fetch live from allowlisted RentWise URL
  const csvPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_CSV_RELATIVE);
  if (fs.existsSync(csvPath)) {
    const histText = fs.readFileSync(csvPath, 'utf8');
    const parsed = validateAndParseRentWiseCsvs({
      liveIndexCsvText: '',
      historyCsvText: histText,
    });
    const coveredLocalities = Array.from(
      new Set(parsed.latestBenchmarks.map((b) => b.locality))
    ).sort();
    const coveredBhkConfigs = Array.from(
      new Set(parsed.latestBenchmarks.map((b) => b.bhkLabel))
    ).sort((a, b) => bhkLabelToNumber(a) - bhkLabelToNumber(b));

    const summary: CurrentMarketSummaryResponse = {
      sourceName: RENTWISE_SOURCE_NAME,
      sourceUrl: RENTWISE_SOURCE_URL,
      liveIndexUrl: RENTWISE_LIVE_INDEX_CSV_URL,
      historyCsvUrl: RENTWISE_HISTORY_CSV_URL,
      sourceLicense: RENTWISE_LICENSE,
      attributionCredit: RENTWISE_ATTRIBUTION,
      dataType: 'aggregate_market_data',
      dataTypeLabel:
        'Aggregate Market Data (Median, P25–P75 & Listing Count — No Individual Listings)',
      importedAt: new Date().toISOString(),
      storageMode: 'verified-local-dataset',
      supabaseTableReady: false,
      freshness: buildFreshnessStatus({
        liveIndexRowsCount: parsed.liveIndexRowsCount,
        historySnapshotRowsCount: parsed.allSnapshots.length,
        earliestAsOfDate: parsed.earliestAsOfDate,
        latestAsOfDate: parsed.latestAsOfDate,
      }),
      validationStats: {
        totalRowsChecked: parsed.totalRowsChecked,
        validSnapshotRows: parsed.allSnapshots.length,
        latestMarketsCount: parsed.latestBenchmarks.length,
        coveredLocalitiesCount: coveredLocalities.length,
        duplicatesRemoved: parsed.duplicatesRemoved,
        invalidRowsRejected: parsed.invalidRowsRejected,
        coveredLocalities,
        coveredBhkConfigs,
      },
      latestBenchmarks: parsed.latestBenchmarks,
      dailyHistory: parsed.allSnapshots.map((s) => ({
        snapshotDate: s.asOfDate,
        locality: s.locality,
        bhkLabel: s.bhkLabel,
        medianRentInr: s.medianRentInr,
        p25RentInr: s.p25RentInr,
        p75RentInr: s.p75RentInr,
        listingsCount: s.listingsCount,
      })),
      disclaimer:
        'Source: RentWise Bangalore Rent Index (rentwise.devshipit.com, CC BY 4.0). Figures reflect aggregate asking-rent distributions across active comparable portal & owner listings at snapshot time (minimum 3 comparable flats per cell) — not signed-lease prices or verified real-time unit availability.',
    };
    cachedSummary = summary;
    return summary;
  }

  return fetchAndImportRentWiseCurrentMarket();
}

export function getLatestCurrentMarketBenchmarksSync(): CurrentMarketBenchmarkRecord[] {
  if (cachedSummary?.latestBenchmarks?.length) {
    return cachedSummary.latestBenchmarks;
  }

  try {
    const jsonPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_JSON_RELATIVE);
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as CurrentMarketSummaryResponse;
      if (Array.isArray(parsed?.latestBenchmarks)) {
        return parsed.latestBenchmarks;
      }
    }
  } catch {
    // Fall through to CSV fallback
  }

  try {
    const csvPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_CSV_RELATIVE);
    if (fs.existsSync(csvPath)) {
      const histText = fs.readFileSync(csvPath, 'utf8');
      return validateAndParseRentWiseCsvs({
        liveIndexCsvText: '',
        historyCsvText: histText,
      }).latestBenchmarks;
    }
  } catch {
    // Return empty list cleanly if no verified dataset exists yet
  }

  return [];
}

export async function syncStoredCurrentMarketToSupabase(): Promise<{
  synced: boolean;
  upsertedCount: number;
  reason?: string;
}> {
  const csvPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_CSV_RELATIVE);
  if (fs.existsSync(csvPath)) {
    const histText = fs.readFileSync(csvPath, 'utf8');
    const parsed = validateAndParseRentWiseCsvs({
      liveIndexCsvText: '',
      historyCsvText: histText,
    });
    return syncCurrentMarketRecordsToSupabase(parsed.allSnapshots);
  }
  const summary = await getCurrentMarketSummary();
  return syncCurrentMarketRecordsToSupabase(summary.latestBenchmarks);
}

function isExecutedDirectly(): boolean {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(path.resolve(process.argv[1]))).href;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isExecutedDirectly()) {
  fetchAndImportRentWiseCurrentMarket({ syncSupabase: true })
    .then((summary) => {
      console.log('\n=== CURRENT BENGALURU RENTAL MARKET IMPORT REPORT ===');
      console.log(`Source: ${summary.sourceName} (${summary.sourceUrl}) · License: ${summary.sourceLicense}`);
      console.log(`Data Type: ${summary.dataTypeLabel}`);
      console.log(`Storage Mode: ${summary.storageMode} (supabaseTableReady=${summary.supabaseTableReady})`);
      console.log(`Snapshots Validated: ${summary.validationStats.validSnapshotRows} valid / ${summary.validationStats.totalRowsChecked} checked (duplicatesRemoved=${summary.validationStats.duplicatesRemoved}, invalidRejected=${summary.validationStats.invalidRowsRejected})`);
      console.log(`Latest Markets: ${summary.validationStats.latestMarketsCount} across ${summary.validationStats.coveredLocalitiesCount} localities & ${summary.validationStats.coveredBhkConfigs.join(', ')}`);
      console.log(`Date Range: ${summary.freshness.earliestAsOfDate} to ${summary.freshness.latestAsOfDate} (status=${summary.freshness.status}, liveIndexRows=${summary.freshness.liveIndexRowsCount})`);
    })
    .catch((err) => {
      console.error('Current market dataset import failed:', err);
      process.exit(1);
    });
}
