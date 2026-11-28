/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_CLEANED_CSV_RELATIVE,
  DEFAULT_SOURCE_CSV_RELATIVE,
  mapBengaluruCsvRowToProperty,
  processBengaluruDataset,
  type BengaluruDatasetSummary,
} from './bengaluruDataset.ts';
import { mapPropertyToSupabaseRow } from './propertyStore.ts';
import {
  checkSupabaseReady,
  getSupabaseAdmin,
  getSupabasePublic,
} from './supabaseClient.ts';

export interface SupabasePostImportVerification {
  verified: boolean;
  totalHistoricalRowsInDb: number;
  unpublishedHistoricalRowsInDb: number;
  publishedHistoricalRowsInDb: number;
  samplePropertiesTotalInDb: number;
  samplePropertiesPublishedInDb: number;
  samplePropertiesPendingInDb: number;
  samplePropertiesIntact: boolean;
  publicRlsHistoricalRowsVisible: number;
  errors: string[];
}

export interface BengaluruImportReport {
  mode: 'dry-run' | 'apply';
  executedWrite: boolean;
  summary: BengaluruDatasetSummary;
  plannedHistoricalRecords: number;
  existingSampleRecordsPreserved: number;
  existingHistoricalRecordsFound: number;
  insertedCount: number;
  skippedExistingCount: number;
  supabaseReady: boolean;
  dbVerification?: SupabasePostImportVerification;
  reason?: string;
  errors: string[];
}

let lastBengaluruImportReport: BengaluruImportReport | null = null;

export function getLastBengaluruImportReport(): BengaluruImportReport | null {
  return lastBengaluruImportReport;
}

export async function verifyBengaluruImportInSupabase(): Promise<SupabasePostImportVerification> {
  const verification: SupabasePostImportVerification = {
    verified: false,
    totalHistoricalRowsInDb: 0,
    unpublishedHistoricalRowsInDb: 0,
    publishedHistoricalRowsInDb: 0,
    samplePropertiesTotalInDb: 0,
    samplePropertiesPublishedInDb: 0,
    samplePropertiesPendingInDb: 0,
    samplePropertiesIntact: false,
    publicRlsHistoricalRowsVisible: -1,
    errors: [],
  };

  const client = getSupabaseAdmin();
  if (!client) {
    verification.errors.push('Supabase admin client unavailable.');
    return verification;
  }

  const { data: histRows, error: histErr } = await client
    .from('properties')
    .select('id, is_published, approval_status, verification_status, data_source_type, is_sample')
    .like('id', 'HIST-BLR-%');

  if (histErr) {
    verification.errors.push(`Historical rows verification query failed: ${histErr.message}`);
  } else {
    const rows = histRows || [];
    verification.totalHistoricalRowsInDb = rows.length;
    verification.unpublishedHistoricalRowsInDb = rows.filter(
      (r: any) => r.is_published === false && r.approval_status === 'pending' && r.is_sample === false
    ).length;
    verification.publishedHistoricalRowsInDb = rows.filter(
      (r: any) => r.is_published === true || r.approval_status === 'approved' || r.verification_status === 'Verified'
    ).length;
  }

  const { data: sampleRows, error: sampleErr } = await client
    .from('properties')
    .select('id, is_published, approval_status, is_sample, verification_status')
    .like('id', 'PROP-BLR-%');

  if (sampleErr) {
    verification.errors.push(`Sample properties check failed: ${sampleErr.message}`);
  } else {
    const rows = sampleRows || [];
    verification.samplePropertiesTotalInDb = rows.length;
    verification.samplePropertiesPublishedInDb = rows.filter(
      (r: any) => r.is_published === true && r.approval_status === 'approved'
    ).length;
    verification.samplePropertiesPendingInDb = rows.filter(
      (r: any) => r.is_published === false && r.approval_status === 'pending'
    ).length;
    const expectedIds = new Set(
      Array.from({ length: 13 }, (_, idx) => `PROP-BLR-${String(idx + 1).padStart(3, '0')}`)
    );
    const presentExpected = rows.filter(
      (r: any) => expectedIds.has(r.id) && r.is_sample === true && r.verification_status !== 'Verified'
    );
    verification.samplePropertiesIntact =
      presentExpected.length === 13 &&
      verification.samplePropertiesPublishedInDb >= 11 &&
      verification.samplePropertiesPendingInDb >= 2;
  }

  const publicClient = getSupabasePublic();
  if (publicClient) {
    const { data: rlsHist, error: rlsErr } = await publicClient
      .from('properties')
      .select('id')
      .like('id', 'HIST-BLR-%');

    if (rlsErr) {
      verification.errors.push(`Public RLS check failed: ${rlsErr.message}`);
    } else {
      verification.publicRlsHistoricalRowsVisible = (rlsHist || []).length;
    }
  }

  verification.verified =
    verification.errors.length === 0 &&
    verification.totalHistoricalRowsInDb === 879 &&
    verification.unpublishedHistoricalRowsInDb === 879 &&
    verification.publishedHistoricalRowsInDb === 0 &&
    verification.samplePropertiesIntact &&
    (verification.publicRlsHistoricalRowsVisible === 0 ||
      verification.publicRlsHistoricalRowsVisible === -1);

  return verification;
}

export async function runBengaluruDatasetImport(options?: {
  apply?: boolean;
  sourceCsvPath?: string;
  cleanedCsvPath?: string;
}): Promise<BengaluruImportReport> {
  const apply = Boolean(options?.apply);
  const { cleanedRows, summary } = processBengaluruDataset({
    sourceCsvPath: options?.sourceCsvPath || DEFAULT_SOURCE_CSV_RELATIVE,
    cleanedCsvPath: options?.cleanedCsvPath || DEFAULT_CLEANED_CSV_RELATIVE,
    writeCleanedCsv: true,
  });

  const mappedProperties = cleanedRows.map((row) =>
    mapBengaluruCsvRowToProperty(row, path.basename(summary.sourceCsvPath))
  );

  const report: BengaluruImportReport = {
    mode: apply ? 'apply' : 'dry-run',
    executedWrite: false,
    summary,
    plannedHistoricalRecords: mappedProperties.length,
    existingSampleRecordsPreserved: 0,
    existingHistoricalRecordsFound: 0,
    insertedCount: 0,
    skippedExistingCount: 0,
    supabaseReady: false,
    errors: [],
  };

  const readiness = await checkSupabaseReady(true);
  report.supabaseReady = readiness.connected && readiness.schemaReady;
  if (!report.supabaseReady) {
    report.reason =
      readiness.reason ||
      'Supabase is not reachable or schema tables are missing in the current environment.';
    lastBengaluruImportReport = report;
    return report;
  }

  const client = getSupabaseAdmin();
  if (!client) {
    report.supabaseReady = false;
    report.reason = 'Failed to initialize Supabase admin client.';
    lastBengaluruImportReport = report;
    return report;
  }

  // Inspect existing IDs without mutating any sample listings (PROP-BLR-001..013)
  const { data: existingRows, error: fetchErr } = await client
    .from('properties')
    .select('id, is_sample, data_source_type');

  if (fetchErr) {
    report.errors.push(`Failed inspecting existing properties: ${fetchErr.message}`);
    lastBengaluruImportReport = report;
    return report;
  }

  const existingIds = new Set<string>();
  for (const row of existingRows || []) {
    existingIds.add(String(row.id));
    if (row.is_sample || String(row.id).startsWith('PROP-BLR-')) {
      report.existingSampleRecordsPreserved += 1;
    }
    if (row.data_source_type === 'aggregate' || String(row.id).startsWith('HIST-BLR-')) {
      report.existingHistoricalRecordsFound += 1;
    }
  }

  const pendingToInsert = mappedProperties.filter((p) => !existingIds.has(p.id));
  report.skippedExistingCount = mappedProperties.length - pendingToInsert.length;

  if (!apply) {
    report.reason =
      'Dry-run completed cleanly. Pass --apply only after user confirms preview and import summary.';
    lastBengaluruImportReport = report;
    return report;
  }

  const BATCH_SIZE = 100;
  for (let i = 0; i < pendingToInsert.length; i += BATCH_SIZE) {
    const batch = pendingToInsert.slice(i, i + BATCH_SIZE).map(mapPropertyToSupabaseRow);
    const { error: upsertErr } = await client
      .from('properties')
      .upsert(batch, { onConflict: 'id', ignoreDuplicates: true });

    if (upsertErr) {
      report.errors.push(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: ${upsertErr.message}`);
    } else {
      report.insertedCount += batch.length;
    }
  }

  report.dbVerification = await verifyBengaluruImportInSupabase();
  if (report.dbVerification.errors.length > 0) {
    report.errors.push(...report.dbVerification.errors);
  }
  report.executedWrite = report.errors.length === 0 && report.dbVerification.verified;
  lastBengaluruImportReport = report;
  return report;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const shouldApply = process.argv.includes('--apply');
  runBengaluruDatasetImport({ apply: shouldApply })
    .then((report) => {
      console.log('=== Bengaluru Historical Dataset Import Report ===');
      console.log(JSON.stringify(report, null, 2));
      if (shouldApply && (!report.supabaseReady || report.errors.length > 0)) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error('Bengaluru dataset processing failed:', err);
      process.exitCode = 1;
    });
}
