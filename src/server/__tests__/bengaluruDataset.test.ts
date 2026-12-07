/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_CLEANED_CSV_RELATIVE,
  mapBengaluruCsvRowToProperty,
  parseCsvRfc4180,
  processBengaluruDataset,
} from '../bengaluruDataset.ts';
import { mapPropertyToSupabaseRow, verifyPropertyByAdmin } from '../propertyStore.ts';
import {
  getDatasetCounts,
  getPropertySourceInfo,
  isApprovedPublicProperty,
  isSampleProperty,
  isVerifiedProperty,
} from '../../utils/propertySource.ts';
import {
  calculatePropertySuitability,
  rankProperties,
} from '../../utils/recommendationEngine.ts';
import {
  buildHistoricalLocalityBreakdown,
  buildHistoricalLocalityOptions,
  computeHistoricalMetrics,
  filterHistoricalRecords,
} from '../../utils/historicalInsights.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { HistoricalInsightsPage } from '../../pages/HistoricalInsightsPage.tsx';
import { PropertyCard } from '../../components/common/PropertyCard.tsx';
import type { HistoricalDatasetMeta } from '../../utils/storage.ts';

test('Bengaluru CSV Filtering, Cleaning & Historical Provenance Suite', async (t) => {
  const result = processBengaluruDataset({ writeCleanedCsv: true });
  const { cleanedRows, summary } = result;

  await t.test('1. Filters strictly Bengaluru/Bangalore records and excludes other cities', () => {
    assert.equal(summary.totalOriginalRecords, 4746);
    assert.equal(summary.totalBengaluruRecordsFound, 886);
    assert.equal(summary.excludedOtherCityRecords, 4746 - 886);

    for (const row of cleanedRows) {
      assert.match(row.city.trim().toLowerCase(), /^(bangalore|bengaluru)$/);
    }
  });

  await t.test('2. Cleans duplicates and invalid outliers while preserving genuine fields', () => {
    assert.equal(summary.removalBreakdown.normalizedDuplicates, 1);
    assert.equal(summary.removalBreakdown.invalidRentOrOutlier, 1);
    assert.equal(summary.removalBreakdown.invalidSize, 5);
    assert.equal(summary.removalBreakdown.totalRemoved, 7);
    assert.equal(summary.finalBengaluruRecords, 879);
    assert.equal(cleanedRows.length, 879);

    // Ensure cleaned locality stripped trailing comma
    assert.ok(cleanedRows.some((r) => r.areaLocality === 'Marutinagar'));
    assert.ok(!cleanedRows.some((r) => r.areaLocality.endsWith(',')));
    // Ensure corrupt rent outlier (3,500,000) was excluded
    assert.ok(!cleanedRows.some((r) => r.rent > 500_000));
    // Ensure tiny <120 sq.ft anomalies were excluded
    assert.ok(!cleanedRows.some((r) => r.size < 120));
  });

  await t.test('3. Saves cleaned Bengaluru-only CSV file with valid RFC-4180 structure', () => {
    const cleanedAbs = path.resolve(process.cwd(), DEFAULT_CLEANED_CSV_RELATIVE);
    assert.ok(fs.existsSync(cleanedAbs), 'Cleaned CSV file should exist');
    const parsed = parseCsvRfc4180(fs.readFileSync(cleanedAbs, 'utf8')).filter((r) =>
      r.some((c) => c.trim() !== '')
    );
    assert.equal(parsed.length, 880); // 1 header + 879 cleaned rows
    assert.deepEqual(parsed[0], summary.availableColumns);
  });

  await t.test('4. Maps historical rows without inventing coords, community scores, or images', () => {
    const sampleProp = mapBengaluruCsvRowToProperty(cleanedRows[0]);
    const info = getPropertySourceInfo(sampleProp);

    assert.ok(sampleProp.id.startsWith('HIST-BLR-'));
    assert.equal(sampleProp.ownerId, null);
    assert.equal(sampleProp.isPublished, false);
    assert.equal(sampleProp.approvalStatus, 'pending');
    assert.equal(sampleProp.dataSourceType, 'aggregate');
    assert.equal(sampleProp.isSample, false);
    assert.equal(sampleProp.verificationStatus, 'Academic Dataset');

    // No fabricated images, coordinates, or community ratings
    assert.equal(sampleProp.imageUrl, '');
    assert.deepEqual(sampleProp.coordinates, [0, 0]);
    assert.equal(sampleProp.communityScore, 0);
    assert.equal(sampleProp.communityBreakdown.status, 'unknown');
    assert.equal(sampleProp.specs.historicalDataset?.coordinatesAvailable, false);
    assert.equal(sampleProp.specs.historicalDataset?.communityDataStatus, 'unknown');
    assert.equal(sampleProp.specs.historicalDataset?.imageAvailable, false);
    assert.equal(sampleProp.sourceDetails?.datasetDate, cleanedRows[0].postedOn);

    // Provenance invariants
    assert.equal(info.isHistorical, true);
    assert.equal(info.isSample, false);
    assert.equal(info.isVerifiedListing, false);
    assert.equal(info.communityDataUnknown, true);
    assert.equal(isVerifiedProperty(sampleProp), false);
    assert.equal(isApprovedPublicProperty(sampleProp), false);
    assert.equal(isSampleProperty(sampleProp), false);

    // Supabase row mapping preserves empty primary_image_url & non-invented [0, 0] coords
    const dbRow = mapPropertyToSupabaseRow(sampleProp);
    assert.equal(dbRow.primary_image_url, '');
    assert.equal(dbRow.latitude, 0);
    assert.equal(dbRow.longitude, 0);
    assert.equal(dbRow.is_published, false);
    assert.equal(dbRow.approval_status, 'pending');
    assert.equal(dbRow.data_source_type, 'aggregate');
    assert.equal(dbRow.is_sample, false);
  });

  await t.test('5. Keeps existing 13 sample properties distinct in dataset counts', () => {
    const historicalSample = cleanedRows.slice(0, 5).map((r) => mapBengaluruCsvRowToProperty(r));
    const counts = getDatasetCounts([...INITIAL_PROPERTIES, ...historicalSample]);
    assert.equal(counts.sampleCount, 13);
    assert.equal(counts.historicalDatasetCount, 5);
    assert.equal(counts.verifiedCount, 0);

    // Unused type-check guard verification reference
    assert.equal(typeof verifyPropertyByAdmin, 'function');
  });

  await t.test('6. Enforces unique HIST-BLR-* IDs and prevents unknown placeholders from entering MCDA scores', () => {
    const mappedAll = cleanedRows.map((r) => mapBengaluruCsvRowToProperty(r));
    const ids = new Set(mappedAll.map((p) => p.id));
    assert.equal(ids.size, 879);
    assert.ok(mappedAll.every((p) => /^HIST-BLR-[0-9A-F]{12}$/.test(p.id)));

    const prefs = {
      userType: 'Working Professional' as const,
      preferredCategory: 'All' as const,
      targetLocality: 'All Localities',
      minBudget: 5000,
      maxBudget: 100000,
      maxDistanceKm: 10,
      requiredAmenities: [],
      requiresMetro: false,
      minCommunityScore: 0,
      weights: { budget: 30, location: 25, amenities: 20, transport: 15, community: 10 },
    };

    assert.equal(rankProperties(mappedAll, prefs).length, 0);

    const directScore = calculatePropertySuitability(mappedAll[0], prefs);
    assert.equal(directScore.breakdown.location.rawScore, null);
    assert.equal(directScore.breakdown.location.isUnknown, true);
    assert.equal(directScore.breakdown.location.weightPercentage, 0);
    assert.equal(directScore.breakdown.location.weightedContribution, 0);
    assert.match(directScore.breakdown.location.explanation, /unknown/i);
    assert.equal(directScore.breakdown.amenities.rawScore, null);
    assert.equal(directScore.breakdown.amenities.isUnknown, true);
    assert.equal(directScore.breakdown.amenities.weightedContribution, 0);
    assert.match(directScore.breakdown.amenities.explanation, /unknown/i);
    assert.equal(directScore.breakdown.transport.rawScore, null);
    assert.equal(directScore.breakdown.transport.isUnknown, true);
    assert.equal(directScore.breakdown.transport.weightedContribution, 0);
    assert.match(directScore.breakdown.transport.explanation, /unknown/i);
    assert.equal(directScore.breakdown.community.rawScore, null);
    assert.equal(directScore.breakdown.community.isUnknown, true);
    assert.equal(directScore.breakdown.community.weightedContribution, 0);
    assert.match(directScore.breakdown.community.explanation, /unavailable/i);
    assert.ok(directScore.unknownFactors.some((f) => /deposit/i.test(f)));
  });

  await t.test('7. /api/historical-insights returns 879 HIST-BLR-* records while /api/properties excludes them', async () => {
    process.env.CREDS_DISABLE_AUTOSTART = 'true';
    const { createApp } = await import('../../../server.ts');
    const app = await createApp({ skipFrontendMiddleware: true });
    const closeStore = app.locals.closeSessionStore as (() => Promise<void>) | undefined;
    let baseUrl = '';
    const srv = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        if (addr && typeof addr !== 'string') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(s);
      });
    });

    try {
      const histRes = await fetch(`${baseUrl}/api/historical-insights`);
      assert.equal(histRes.status, 200);
      const histData = (await histRes.json()) as {
        records: Array<{ id: string; rent: number; locality: string; postedOn: string }>;
        totalCount: number;
        source: string;
        notice: string;
        datasetMeta?: HistoricalDatasetMeta;
      };
      assert.equal(histData.totalCount, 879);
      assert.equal(histData.records.length, 879);
      assert.ok(histData.records.every((r) => r.id.startsWith('HIST-BLR-') && r.rent > 0));
      assert.equal(
        histData.notice,
        'Historical dataset: April–July 2022. These records are for academic analysis and do not represent current property availability or current market prices.'
      );
      assert.ok(histData.datasetMeta, 'datasetMeta provenance object should be returned');
      assert.equal(
        histData.datasetMeta!.datasetTitle,
        'House Rent Prediction Dataset (Bengaluru Subset)'
      );
      assert.equal(histData.datasetMeta!.sourceCsvIdentifier, 'House_Rent_Dataset_347368b0.csv');
      assert.equal(histData.datasetMeta!.datasetPeriod, 'April–July 2022');
      assert.match(histData.datasetMeta!.cleaningPipeline, /4,746.*886.*879/);
      assert.deepEqual(histData.datasetMeta!.unavailableFields, [
        'community livability scores',
        'GPS coordinates',
        'amenities',
        'security deposits',
        'property photos',
      ]);
      assert.match(histData.datasetMeta!.attributionGapNote, /not available in this repository/i);

      const pubRes = await fetch(`${baseUrl}/api/properties`);
      assert.equal(pubRes.status, 200);
      const pubData = (await pubRes.json()) as {
        properties: Array<{ id: string; dataSourceType?: string }>;
      };
      assert.ok(
        pubData.properties.every(
          (p) => !p.id.startsWith('HIST-BLR-') && p.dataSourceType !== 'aggregate'
        )
      );
    } finally {
      srv.closeAllConnections?.();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await closeStore?.();
    }
  });

  await t.test('8. Historical Insights filter locality count matches summary neighborhoods count (425 distinct)', () => {
    const records = cleanedRows.map((row) => ({
      id: `HIST-TEST-${row.areaLocality}`,
      postedOn: row.postedOn,
      bhk: row.bhk,
      rent: row.rent,
      sizeSqFt: row.size,
      floor: row.floor,
      areaType: row.areaType,
      locality: row.areaLocality,
      furnishingStatus: row.furnishingStatus,
      tenantPreferred: row.tenantPreferred,
      bathrooms: row.bathroom,
      pointOfContact: row.pointOfContact,
    }));

    // Verify raw dataset retains untouched case variants (Whitefield x2, whitefield x12)
    assert.equal(records.filter((r) => r.locality === 'Whitefield').length, 2);
    assert.equal(records.filter((r) => r.locality === 'whitefield').length, 12);

    const options = buildHistoricalLocalityOptions(records);
    const metrics = computeHistoricalMetrics(records);
    const breakdown = buildHistoricalLocalityBreakdown(records);

    assert.equal(options.length, 425);
    assert.equal(metrics.uniqueLocalities, 425);
    assert.equal(options.length, metrics.uniqueLocalities);

    const whitefieldOpt = options.find(([loc]) => loc.toLowerCase() === 'whitefield');
    assert.deepEqual(whitefieldOpt, ['Whitefield', 14]);

    const whitefieldBreakdown = breakdown.find((b) => b.locality.toLowerCase() === 'whitefield');
    assert.equal(whitefieldBreakdown?.locality, 'Whitefield');
    assert.equal(whitefieldBreakdown?.count, 14);

    const filteredWhitefield = filterHistoricalRecords(records, {
      selectedLocality: 'Whitefield',
      selectedBhk: 'All',
      selectedFurnishing: 'All',
      minRentInput: '',
      maxRentInput: '',
    });
    assert.equal(filteredWhitefield.length, 14);
    assert.equal(computeHistoricalMetrics(filteredWhitefield).uniqueLocalities, 1);
  });

  await t.test('9. HistoricalInsightsPage renders provenance, April–July 2022 period, unavailable fields, low-sample warning, and distinct red loadError', () => {
    const sampleRecords = cleanedRows.slice(0, 10).map((row) => ({
      id: `HIST-TEST-${row.areaLocality}-${row.rent}`,
      postedOn: row.postedOn,
      bhk: row.bhk,
      rent: row.rent,
      sizeSqFt: row.size,
      floor: row.floor,
      areaType: row.areaType,
      locality: row.areaLocality,
      furnishingStatus: row.furnishingStatus,
      tenantPreferred: row.tenantPreferred,
      bathrooms: row.bathroom,
      pointOfContact: row.pointOfContact,
    }));
    const lowSampleLocality = sampleRecords[0].locality;

    const loadedHtml = renderToStaticMarkup(
      React.createElement(HistoricalInsightsPage, {
        initialData: {
          records: sampleRecords,
          totalCount: sampleRecords.length,
          source: 'supabase-postgres',
          notice:
            'Historical dataset: April–July 2022. These records are for academic analysis and do not represent current property availability or current market prices.',
          datasetMeta: {
            datasetTitle: 'House Rent Prediction Dataset (Bengaluru Subset)',
            sourceCsvIdentifier: 'House_Rent_Dataset_347368b0.csv',
            datasetPeriod: 'April–July 2022',
            cleaningPipeline: '4,746 India records → 886 Bengaluru records → 879 cleaned records',
            unavailableFields: [
              'community livability scores',
              'GPS coordinates',
              'amenities',
              'security deposits',
              'property photos',
            ],
            attributionGapNote:
              'Original author, publication date, licence, and external download URL are not available in this repository.',
          },
        },
        initialLocality: lowSampleLocality,
      })
    );

    assert.ok(loadedHtml.includes('Archival 2022 Data — Not Live Market'));
    assert.ok(loadedHtml.includes('April–July 2022'));
    assert.ok(loadedHtml.includes('Dataset Source:'));
    assert.ok(loadedHtml.includes('House Rent Prediction Dataset (Bengaluru Subset)'));
    assert.ok(loadedHtml.includes('House_Rent_Dataset_347368b0.csv'));
    assert.ok(loadedHtml.includes('Storage Location:'));
    assert.ok(loadedHtml.includes('Supabase PostgreSQL'));
    assert.ok(loadedHtml.includes('What You Can and Cannot Conclude'));
    assert.ok(loadedHtml.includes('Unavailable CSV Fields — Not Fabricated'));
    assert.ok(loadedHtml.includes('community livability scores'));
    assert.ok(loadedHtml.includes('GPS coordinates'));
    assert.ok(loadedHtml.includes('security deposits'));
    assert.ok(loadedHtml.includes('2022 CSV Tenant &amp; Contact Type (Inactive)'));
    assert.ok(loadedHtml.includes('not active contact channels'));
    assert.ok(loadedHtml.includes('Low-Sample Locality Warning'));
    assert.ok(loadedHtml.includes('Rent by BHK (April–July 2022 Historical Snapshot)'));
    assert.ok(loadedHtml.includes('Rent Distribution Chart (April–July 2022)'));
    assert.ok(loadedHtml.includes('Furnishing Distribution (April–July 2022)'));
    assert.ok(loadedHtml.includes('Top Localities Summary (April–July 2022)'));
    assert.ok(loadedHtml.includes('Dataset Records Explorer (April–July 2022)'));
    assert.ok(loadedHtml.includes('bg-amber-50'));
    assert.ok(!loadedHtml.includes('bg-rose-50'));

    const errorHtml = renderToStaticMarkup(
      React.createElement(HistoricalInsightsPage, {
        initialError: 'Database connection timed out',
      })
    );
    assert.ok(errorHtml.includes('bg-rose-50'));
    assert.ok(errorHtml.includes('API Load Error'));
    assert.ok(errorHtml.includes('Database connection timed out'));
    assert.ok(errorHtml.includes('bg-amber-50'));
  });

  await t.test('10. PropertyCard never displays fabricated 0 km to hub for historical dataset properties', () => {
    const historicalProp = mapBengaluruCsvRowToProperty(cleanedRows[0]);
    assert.equal(historicalProp.distance, 0);

    const cardHtml = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: historicalProp,
        onSelect: () => undefined,
      })
    );

    assert.ok(!cardHtml.includes('0 km to hub'));
    assert.ok(cardHtml.includes('Hub distance unavailable (Historical)'));
    assert.ok(cardHtml.includes('Metro distance not verified'));
  });
});
