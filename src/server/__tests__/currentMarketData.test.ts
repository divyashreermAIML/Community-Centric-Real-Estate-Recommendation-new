/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../../../server.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { resolveSafeWorkspacePath, processBengaluruDataset } from '../bengaluruDataset.ts';
import {
  buildFreshnessStatus,
  DEFAULT_CURRENT_MARKET_CSV_RELATIVE,
  getCurrentMarketSummary,
  mapSupabaseRowToBenchmarkRecord,
  validateAndParseRentWiseCsvs,
} from '../currentMarketDataset.ts';
import { getTrainedRentModelArtifact, predictRentForProperty } from '../ml/modelLoader.ts';
import { DEFAULT_MCDA_WEIGHTS, evaluateRecommendations } from '../../utils/recommendationEngine.ts';
import { CurrentMarketPanel } from '../../components/common/CurrentMarketPanel.tsx';
import { PropertyMlPredictionPanel } from '../../components/common/AiRentalPricePredictionCard.tsx';
import type { RecommendationPreferences } from '../../types/property.ts';

async function withTestServer(fn: (baseUrl: string) => Promise<void>) {
  process.env.CREDS_DISABLE_AUTOSTART = 'true';
  const app = await createApp({ skipFrontendMiddleware: true });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral test port');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.locals.closeSessionStore?.();
  }
}

test('Current Bengaluru Rental Market Integration, Validation, ML/MCDA & UI Suite', async (t) => {
  await t.test('Downloaded RentWise CSV validates cleanly with 491 snapshots, 31 latest markets & zero corrupt rows', () => {
    const csvPath = resolveSafeWorkspacePath(DEFAULT_CURRENT_MARKET_CSV_RELATIVE);
    assert.equal(fs.existsSync(csvPath), true, 'Verified RentWise CSV snapshot file must exist');
    const csvText = fs.readFileSync(csvPath, 'utf8');

    const parsed = validateAndParseRentWiseCsvs({
      liveIndexCsvText: 'area,area_id,bhk,median_rent_inr,p25,p75,listings,as_of\n',
      historyCsvText: csvText,
    });

    assert.equal(parsed.totalRowsChecked, 491);
    assert.equal(parsed.allSnapshots.length, 491);
    assert.equal(parsed.duplicatesRemoved, 0);
    assert.equal(parsed.invalidRowsRejected, 0);
    assert.equal(parsed.latestBenchmarks.length, 31);
    assert.equal(parsed.earliestAsOfDate, '2026-10-27');
    assert.equal(parsed.latestAsOfDate, '2026-11-13');
    assert.ok(
      parsed.latestBenchmarks.every(
        (b) =>
          b.dataType === 'aggregate_market_data' &&
          b.p25RentInr <= b.medianRentInr &&
          b.medianRentInr <= b.p75RentInr &&
          b.listingsCount > 0 &&
          /^\d{4}-\d{2}-\d{2}$/.test(b.asOfDate)
      )
    );

    const whitefield2 = parsed.latestBenchmarks.find(
      (b) => b.locality === 'Whitefield' && b.bhkLabel === '2BHK'
    );
    assert.ok(whitefield2, 'Whitefield 2BHK must exist in latest RentWise markets');
    assert.equal(whitefield2!.medianRentInr, 42000);
    assert.equal(whitefield2!.listingsCount, 7);
    assert.equal(whitefield2!.historical2022Baseline?.scope, 'locality_and_bhk');
  });

  await t.test('CSV validator rejects duplicates, invalid rents, inverted quartiles, missing localities & bad dates', () => {
    const dirtyCsv = [
      'snapshot_date,area,area_id,bhk,median_rent_inr,p25,p75,listings',
      '2026-11-13,Koramangala,5,2BHK,42000,36000,50000,12',
      '2026-11-13,Koramangala,5,2BHK,42000,36000,50000,12', // duplicate
      '2026-11-13,,5,2BHK,42000,36000,50000,12', // missing locality
      '2026-11-13,Indiranagar,7,2BHK,-500,100,200,5', // invalid rent
      '2026-11-13,Whitefield,10,2BHK,30000,35000,40000,5', // p25 > median
      'not-a-date,HSR Layout,3,2BHK,35000,30000,40000,5', // bad date
    ].join('\n');

    const res = validateAndParseRentWiseCsvs({
      liveIndexCsvText: '',
      historyCsvText: dirtyCsv,
    });

    assert.equal(res.allSnapshots.length, 1);
    assert.equal(res.duplicatesRemoved, 1);
    assert.equal(res.invalidRowsRejected, 4);
  });

  await t.test('Freshness status truthfully flags stale_snapshot when live index is 0 or snapshot age exceeds 14 days', () => {
    const stale = buildFreshnessStatus({
      liveIndexRowsCount: 0,
      historySnapshotRowsCount: 491,
      earliestAsOfDate: '2026-10-27',
      latestAsOfDate: '2026-11-13',
      referenceDateIso: '2026-11-30',
    });
    assert.equal(stale.status, 'stale_snapshot');
    assert.equal(stale.daysSinceLatestSnapshot, 17);
    assert.ok(stale.warningMessage?.includes('0 active markets'));
    assert.ok(stale.warningMessage?.includes('not live individual unit availability'));

    const unavailable = buildFreshnessStatus({
      liveIndexRowsCount: 0,
      historySnapshotRowsCount: 0,
      earliestAsOfDate: null,
      latestAsOfDate: null,
    });
    assert.equal(unavailable.status, 'unavailable');

    const current = buildFreshnessStatus({
      liveIndexRowsCount: 31,
      historySnapshotRowsCount: 491,
      earliestAsOfDate: '2026-11-15',
      latestAsOfDate: '2026-11-28',
      referenceDateIso: '2026-11-30',
    });
    assert.equal(current.status, 'current');
    assert.equal(current.warningMessage, null);
  });

  await t.test('2022 Historical dataset (879), 13 sample properties & 2022 Random Forest artifact remain strictly preserved', () => {
    const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
    assert.equal(cleanedRows.length, 879);
    assert.equal(INITIAL_PROPERTIES.length, 13);

    const artifact = getTrainedRentModelArtifact();
    assert.equal(artifact.datasetMetadata.totalCleanedRows, 879);
    assert.equal(artifact.split.trainCount, 700);
    assert.equal(artifact.split.testCount, 179);
    assert.ok(artifact.evaluationMetrics.primary.r2Score > 0.7);
  });

  await t.test('API endpoints /api/current-market and /api/predict-rent serve verified aggregate benchmarks alongside 2022 ML estimates', async () => {
    await withTestServer(async (baseUrl) => {
      const marketRes = await fetch(`${baseUrl}/api/current-market`);
      assert.equal(marketRes.status, 200);
      const marketJson = (await marketRes.json()) as Awaited<ReturnType<typeof getCurrentMarketSummary>> & {
        filteredBenchmarks: any[];
      };

      assert.equal(marketJson.dataType, 'aggregate_market_data');
      assert.equal(marketJson.latestBenchmarks.length, 31);
      assert.equal(marketJson.filteredBenchmarks.length, 31);
      assert.equal(marketJson.freshness.status, 'stale_snapshot');
      assert.equal(marketJson.validationStats.coveredLocalitiesCount, 13);

      const filteredRes = await fetch(`${baseUrl}/api/current-market?locality=Whitefield&bhk=2BHK`);
      assert.equal(filteredRes.status, 200);
      const filteredJson = (await filteredRes.json()) as { filteredBenchmarks: any[] };
      assert.equal(filteredJson.filteredBenchmarks.length, 1);
      assert.equal(filteredJson.filteredBenchmarks[0].locality, 'Whitefield');
      assert.equal(filteredJson.filteredBenchmarks[0].medianRentInr, 42000);

      const badBhkRes = await fetch(`${baseUrl}/api/current-market?bhk=99BHK`);
      assert.equal(badBhkRes.status, 400);

      const predRes = await fetch(`${baseUrl}/api/predict-rent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bhk: 2,
          sizeSqFt: 1200,
          bathrooms: 2,
          locality: 'Whitefield',
          furnishingStatus: 'Semi-Furnished',
          actualRent: 38000,
          category: 'Residential',
        }),
      });
      assert.equal(predRes.status, 200);
      const predJson = (await predRes.json()) as { prediction: any };
      assert.ok(predJson.prediction.predictedRent > 10000);
      assert.ok(predJson.prediction.currentMarketBenchmark?.matched);
      assert.equal(predJson.prediction.currentMarketBenchmark.locality, 'Whitefield');
      assert.equal(predJson.prediction.currentMarketBenchmark.bhkLabel, '2BHK');
      assert.equal(predJson.prediction.currentMarketBenchmark.medianRentInr, 42000);
      assert.equal(predJson.prediction.currentMarketBenchmark.dataType, 'aggregate_market_data');
      assert.equal(
        predJson.prediction.currentMarketBenchmark.mlEstimateVsCurrentDiffInr,
        42000 - predJson.prediction.predictedRent
      );
    });
  });

  await t.test('MCDA strict filters remain non-overridable when current market benchmarks are attached', async () => {
    const summary = await getCurrentMarketSummary();
    const publicProps = INITIAL_PROPERTIES.filter(
      (p) => p.isPublished === true && p.approvalStatus === 'approved'
    );
    const mlPredictionsById: Record<string, ReturnType<typeof predictRentForProperty>> = {};
    for (const p of publicProps) {
      mlPredictionsById[p.id] = predictRentForProperty(p);
    }

    // Strict Residential 3 BHK max ₹50,000 -> PROP-BLR-006 (Indiranagar 3BHK, ₹55k) must NOT become exact match
    const strictPrefs: RecommendationPreferences = {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 15000,
      maxBudget: 50000,
      maxDistanceKm: 4.0,
      requiredAmenities: ['Power Backup'],
      requiresMetro: false,
      minCommunityScore: 90,
      preferredBhk: '3 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const res = evaluateRecommendations(INITIAL_PROPERTIES, strictPrefs, {
      mlPredictionsById,
      currentMarketBenchmarks: summary.latestBenchmarks,
    });

    assert.equal(res.hasExactMatches, true);
    assert.ok(res.exactMatches.every((r) => r.property.rent <= 50000 && r.property.communityScore >= 90));
    assert.ok(!res.exactMatches.some((r) => r.property.id === 'PROP-BLR-006'));

    // With higher ceiling (₹65k), Indiranagar 3BHK (PROP-BLR-006) matches and displays RentWise benchmark
    const higherPrefs = { ...strictPrefs, maxBudget: 65000 };
    const higherRes = evaluateRecommendations(INITIAL_PROPERTIES, higherPrefs, {
      mlPredictionsById,
      currentMarketBenchmarks: summary.latestBenchmarks,
    });
    const indiranagar = higherRes.exactMatches.find((r) => r.property.id === 'PROP-BLR-006');
    assert.ok(indiranagar?.currentMarketComparison?.matched);
    assert.equal(indiranagar!.currentMarketComparison!.locality, 'Indiranagar');
    assert.equal(indiranagar!.currentMarketComparison!.bhkLabel, '3BHK');
    assert.ok(
      indiranagar!.rankingReasons.some((reason) => reason.includes('Current Market Snapshot'))
    );
  });

  await t.test('CurrentMarketPanel renders honest stale-snapshot labels when stale and current labels only when current', async () => {
    const summary = await getCurrentMarketSummary();
    assert.equal(summary.freshness.status, 'stale_snapshot');

    const staleHtml = renderToStaticMarkup(
      React.createElement(CurrentMarketPanel, {
        initialSummary: summary,
      })
    );

    assert.ok(!staleHtml.includes('Current Bengaluru Rental Market'));
    assert.ok(!staleHtml.includes('Current Median'));
    assert.ok(!staleHtml.includes('Source-Verified'));
    assert.ok(!staleHtml.includes('Verified Snapshot'));
    assert.ok(!staleHtml.includes('verified April–July'));
    assert.ok(staleHtml.includes('Latest Available Market Snapshot'));
    assert.ok(staleHtml.includes('Snapshot Median'));
    assert.ok(staleHtml.includes('Stale Snapshot'));
    assert.ok(staleHtml.includes('paused or unavailable'));
    assert.ok(staleHtml.includes('RentWise Bangalore Rent Index'));
    assert.ok(staleHtml.includes('CC BY 4.0'));
    assert.ok(staleHtml.includes('Koramangala'));
    assert.ok(staleHtml.includes('₹42,000'));
    assert.ok(staleHtml.includes('2026-11-13'));

    const currentHtml = renderToStaticMarkup(
      React.createElement(CurrentMarketPanel, {
        initialSummary: {
          ...summary,
          freshness: {
            ...summary.freshness,
            status: 'current',
            liveIndexRowsCount: 31,
            daysSinceLatestSnapshot: 1,
            warningMessage: null,
          },
        },
      })
    );
    assert.ok(currentHtml.includes('Current Bengaluru Rental Market'));
    assert.ok(currentHtml.includes('Current Median'));
    assert.ok(!currentHtml.includes('Stale Snapshot Notice'));

    const indiranagarProp = INITIAL_PROPERTIES.find((p) => p.id === 'PROP-BLR-006')!;
    const pred = predictRentForProperty(indiranagarProp);
    assert.ok(pred.currentMarketBenchmark?.matched);
    assert.equal(pred.currentMarketBenchmark!.isStaleSnapshot, true);

    const mlStaleHtml = renderToStaticMarkup(
      React.createElement(PropertyMlPredictionPanel, {
        property: indiranagarProp,
        initialPrediction: pred,
      })
    );
    assert.ok(mlStaleHtml.includes('Latest Available Market Snapshot'));
    assert.ok(mlStaleHtml.includes('Snapshot Median'));
    assert.ok(mlStaleHtml.includes('Snapshot Date:'));
    assert.ok(mlStaleHtml.includes('Stale Snapshot Notice:'));
    assert.ok(!mlStaleHtml.includes('Current Market Benchmark'));
    assert.ok(!mlStaleHtml.includes('Current Median Rent'));
    assert.ok(!/verified/i.test(mlStaleHtml));

    const mlCurrentHtml = renderToStaticMarkup(
      React.createElement(PropertyMlPredictionPanel, {
        property: indiranagarProp,
        marketFreshness: { status: 'current' },
        initialPrediction: {
          ...pred,
          currentMarketBenchmark: {
            ...pred.currentMarketBenchmark!,
            isStaleSnapshot: false,
            staleNotice: null,
          },
        },
      })
    );
    assert.ok(mlCurrentHtml.includes('Current Market Benchmark'));
    assert.ok(mlCurrentHtml.includes('Current Median Rent'));
    assert.ok(mlCurrentHtml.includes('2022 ML vs. Current Market'));
    assert.ok(!mlCurrentHtml.includes('Latest Available Market Snapshot'));
  });

  await t.test('Supabase row mapper hydrates current_rental_market_benchmarks rows accurately', () => {
    const mapped = mapSupabaseRowToBenchmarkRecord({
      id: 'RENTWISE-BLR-2026-11-12-WHITEFIELD-2BHK',
      source_name: 'RentWise Bangalore Rent Index',
      source_url: 'https://rentwise.devshipit.com/data',
      source_file_url: 'https://rentwise.devshipit.com/data/rent-history.csv',
      source_license: 'CC BY 4.0',
      data_type: 'aggregate_market_data',
      city: 'Bengaluru',
      locality: 'Whitefield',
      source_area_id: 10,
      bhk_label: '2BHK',
      bhk_num: 2,
      median_rent_inr: 42000,
      p25_rent_inr: 35000,
      p75_rent_inr: 51000,
      listings_count: 7,
      as_of_date: '2026-11-12',
      imported_at: '2026-11-30T00:00:00.000Z',
      is_latest_for_market: true,
    });
    assert.equal(mapped.id, 'RENTWISE-BLR-2026-11-12-WHITEFIELD-2BHK');
    assert.equal(mapped.locality, 'Whitefield');
    assert.equal(mapped.bhkLabel, '2BHK');
    assert.equal(mapped.medianRentInr, 42000);
    assert.equal(mapped.p25RentInr, 35000);
    assert.equal(mapped.p75RentInr, 51000);
    assert.equal(mapped.listingsCount, 7);
    assert.equal(mapped.isLatestForMarket, true);
    assert.equal(mapped.dataType, 'aggregate_market_data');
  });
});
