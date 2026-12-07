/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../../../server.ts';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import {
  getMlModelSummary,
  getTrainedRentModelArtifact,
  predictRentForProperty,
  predictRentWithLoadedModel,
} from '../ml/modelLoader.ts';
import { processBengaluruDataset, mapBengaluruCsvRowToProperty } from '../bengaluruDataset.ts';
import {
  DEFAULT_MCDA_WEIGHTS,
  evaluateRecommendations,
} from '../../utils/recommendationEngine.ts';
import { RecommendationPage } from '../../pages/RecommendationPage.tsx';
import { PropertyModal } from '../../components/common/PropertyModal.tsx';
import {
  InteractiveAiRentPredictor,
  PropertyMlPredictionPanel,
} from '../../components/common/AiRentalPricePredictionCard.tsx';
import { AuthProvider } from '../../context/AuthContext.tsx';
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

test('ML Rental Price Prediction, API Endpoints, Hybrid MCDA & UI Suite', async (t) => {
  await t.test('Trained Random Forest artifact has verified 879-row split and strong held-out test metrics', () => {
    const artifact = getTrainedRentModelArtifact();
    assert.equal(artifact.randomSeed, 42);
    assert.equal(artifact.datasetMetadata.totalCleanedRows, 879);
    assert.equal(artifact.split.trainCount + artifact.split.testCount, 879);
    assert.equal(artifact.split.trainCount, 700);
    assert.equal(artifact.split.testCount, 179);

    const rf = artifact.evaluationMetrics.primary;
    assert.equal(rf.modelId, 'random_forest');
    assert.ok(rf.r2Score > 0.7, `Expected Random Forest test R² > 0.70, got ${rf.r2Score}`);
    assert.ok(rf.maeInr > 1000 && rf.maeInr < 8500, `Unexpected MAE: ${rf.maeInr}`);
    assert.ok(rf.rmseInr > rf.maeInr, 'RMSE must exceed MAE');
    assert.equal(artifact.evaluationMetrics.comparison.length, 3);

    const impSum = artifact.featureImportances.reduce((acc, item) => acc + item.importancePercent, 0);
    assert.ok(impSum >= 98 && impSum <= 102, `Expected permutation importances sum ~100%, got ${impSum}`);
  });

  await t.test('Model inference scales sensibly with BHK/area and handles unknown/missing values safely', () => {
    const smallPred = predictRentWithLoadedModel({
      bhk: 1,
      sizeSqFt: 550,
      bathrooms: 1,
      locality: 'Electronic City',
      furnishingStatus: 'Unfurnished',
      areaType: 'Super Area',
      floor: '1 out of 4',
    });

    const largePred = predictRentWithLoadedModel({
      bhk: 3,
      sizeSqFt: 1950,
      bathrooms: 3,
      locality: 'Indiranagar',
      furnishingStatus: 'Furnished',
      areaType: 'Carpet Area',
      floor: '4 out of 6',
      actualRent: 58000,
    });

    assert.ok(
      largePred.predictedRent > smallPred.predictedRent * 1.8,
      `3 BHK Indiranagar (${largePred.predictedRent}) should substantially exceed 1 BHK Electronic City (${smallPred.predictedRent})`
    );
    assert.ok(largePred.predictionInterval.low <= largePred.predictedRent);
    assert.ok(largePred.predictionInterval.high >= largePred.predictedRent);
    assert.equal(largePred.actualRent, 58000);
    assert.ok(largePred.topFeatureContributions.length >= 4);

    // Sparse/unknown input falls back gracefully without crashing
    const sparsePred = predictRentWithLoadedModel({
      locality: 'Unmapped Outer Village XYZ',
    });
    assert.ok(sparsePred.predictedRent >= 3000);
    assert.equal(sparsePred.localityMatchedInTraining, false);
    assert.ok(sparsePred.usedDefaultsForMissing.length >= 3);
  });

  await t.test('Backend ML endpoints validate inputs and serve real Random Forest predictions', async () => {
    await withTestServer(async (baseUrl) => {
      const infoRes = await fetch(`${baseUrl}/api/ml/model-info`);
      assert.equal(infoRes.status, 200);
      const infoJson = (await infoRes.json()) as ReturnType<typeof getMlModelSummary>;
      assert.equal(infoJson.datasetMetadata.totalCleanedRows, 879);
      assert.ok(infoJson.evaluationMetrics.primary.r2Score > 0.7);

      const batchRes = await fetch(`${baseUrl}/api/ml/property-predictions`);
      assert.equal(batchRes.status, 200);
      const batchJson = (await batchRes.json()) as {
        predictionsByPropertyId: Record<string, any>;
      };
      assert.ok(batchJson.predictionsByPropertyId['PROP-BLR-005']);
      assert.equal(batchJson.predictionsByPropertyId['PROP-BLR-005'].domainApplicability, 'direct_residential');
      assert.equal(batchJson.predictionsByPropertyId['PROP-BLR-003'].domainApplicability, 'non_residential_reference');

      const validPredRes = await fetch(`${baseUrl}/api/predict-rent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bhk: 2,
          sizeSqFt: 1200,
          bathrooms: 2,
          locality: 'Koramangala',
          furnishingStatus: 'Semi-Furnished',
          actualRent: 36000,
        }),
      });
      assert.equal(validPredRes.status, 200);
      const validPredJson = (await validPredRes.json()) as { prediction: any };
      assert.ok(validPredJson.prediction.predictedRent > 5000);
      assert.equal(validPredJson.prediction.actualRent, 36000);

      // Invalid payload rejected with 400
      const invalidRes = await fetch(`${baseUrl}/api/predict-rent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bhk: 45, sizeSqFt: -10 }),
      });
      assert.equal(invalidRes.status, 400);
    });
  });

  await t.test('Hybrid ML + MCDA engine preserves strict filters, domain honesty, and bounded adjustments', () => {
    const publicProps = INITIAL_PROPERTIES.filter(
      (p) => p.isPublished === true && p.approvalStatus === 'approved'
    );
    const mlPredictionsById: Record<string, ReturnType<typeof predictRentForProperty>> = {};
    for (const p of publicProps) {
      mlPredictionsById[p.id] = predictRentForProperty(p);
    }

    const scenario5Prefs: RecommendationPreferences = {
      userType: 'Family',
      preferredCategory: 'All',
      targetLocality: 'All Localities',
      minBudget: 10000,
      maxBudget: 60000,
      maxDistanceKm: 3.5,
      requiredAmenities: ['Power Backup', '24/7 Security & CCTV', 'Gym Access', 'Swimming Pool', 'Covered Parking'],
      requiresMetro: true,
      minCommunityScore: 90,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      weights: { budget: 10, location: 15, amenities: 35, transport: 15, community: 25 },
    };

    const hybridEval = evaluateRecommendations(INITIAL_PROPERTIES, scenario5Prefs, {
      mlPredictionsById,
    });

    assert.equal(hybridEval.hasExactMatches, true);
    assert.ok(hybridEval.exactMatches.every((r) => r.property.communityScore >= 90));
    assert.ok(hybridEval.exactMatches.every((r) => r.property.rent <= 60000));

    const residentialMatch = hybridEval.exactMatches.find((r) => r.property.id === 'PROP-BLR-005');
    assert.ok(residentialMatch?.mlValuation);
    assert.equal(residentialMatch!.mlValuation!.domainApplicability, 'direct_residential');
    assert.ok(
      Math.abs(residentialMatch!.mlValuation!.hybridAdjustmentPoints) <= 2.5,
      'ML adjustment must stay strictly bounded within ±2.5 pts'
    );
    assert.ok(
      residentialMatch!.rankingReasons.some((reason) => reason.includes('ML Price Benchmark'))
    );

    const pgMatch = hybridEval.exactMatches.find((r) => r.property.id === 'PROP-BLR-003');
    assert.ok(pgMatch?.mlValuation);
    assert.equal(pgMatch!.mlValuation!.domainApplicability, 'non_residential_reference');
    assert.equal(pgMatch!.mlValuation!.hybridAdjustmentPoints, 0);

    // Historical dataset rows remain strictly excluded even with hybrid engine
    const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
    const histProps = cleanedRows.slice(0, 5).map((r) => mapBengaluruCsvRowToProperty(r));
    const histEval = evaluateRecommendations(histProps, {
      ...scenario5Prefs,
      minCommunityScore: 0,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(histEval.exactMatches.length, 0);
  });

  await t.test('RecommendationPage and PropertyModal render AI Rental Price Prediction UI cleanly', () => {
    const sampleProp = INITIAL_PROPERTIES.find((p) => p.id === 'PROP-BLR-005')!;
    const recHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: INITIAL_PROPERTIES,
        preferences: {
          userType: 'Family',
          preferredCategory: 'Residential',
          targetLocality: 'All Localities',
          minBudget: 15000,
          maxBudget: 60000,
          maxDistanceKm: 4.0,
          requiredAmenities: ['Power Backup'],
          requiresMetro: false,
          minCommunityScore: 75,
          preferredBhk: 'Any',
          preferredFurnishing: 'Any',
          weights: { ...DEFAULT_MCDA_WEIGHTS },
        },
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(recHtml.includes('AI Rental Price Prediction'));
    assert.ok(recHtml.includes('Hybrid ML + MCDA Property Recommendation Engine'));

    const samplePrediction = predictRentForProperty(sampleProp);
    const panelHtml = renderToStaticMarkup(
      React.createElement(PropertyMlPredictionPanel, {
        property: sampleProp,
        initialPrediction: samplePrediction,
      })
    );
    assert.ok(panelHtml.includes('AI Rental Price Prediction'));
    assert.ok(panelHtml.includes(`₹${samplePrediction.predictedRent.toLocaleString('en-IN')}`));
    assert.ok(panelHtml.includes(`₹${samplePrediction.modelMetrics.maeInr.toLocaleString('en-IN')}`));

    const modalHtml = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(PropertyModal, {
          property: sampleProp,
          onClose: () => {},
        })
      )
    );
    assert.ok(modalHtml.includes('AI Rental Price Prediction'));
    assert.ok(modalHtml.includes(sampleProp.name));
  });

  await t.test('PropertyMlPredictionPanel and InteractiveAiRentPredictor adapt labels truthfully between stale and current snapshots', () => {
    const indiranagarProp = INITIAL_PROPERTIES.find((p) => p.id === 'PROP-BLR-006')!;
    const pred = predictRentForProperty(indiranagarProp);
    assert.ok(pred.currentMarketBenchmark?.matched);

    // 1. Stale snapshot (real default state when snapshot is >14 days old or freshness.status !== 'current')
    const staleInteractiveHtml = renderToStaticMarkup(
      React.createElement(InteractiveAiRentPredictor, {
        modelInfo: getMlModelSummary(),
        defaultLocality: 'Indiranagar',
        initialResult: pred,
        marketFreshness: { status: 'stale_snapshot' },
      })
    );
    assert.ok(staleInteractiveHtml.includes('Latest Available Market Snapshot'));
    assert.ok(staleInteractiveHtml.includes('Snapshot Median'));
    assert.ok(staleInteractiveHtml.includes(pred.currentMarketBenchmark!.asOfDate));
    assert.ok(staleInteractiveHtml.includes('Stale Snapshot Notice:'));
    assert.ok(!staleInteractiveHtml.includes('Current RentWise Benchmark'));
    assert.ok(!staleInteractiveHtml.includes('Current Median'));
    assert.ok(!/verified/i.test(staleInteractiveHtml));

    // 2. Current snapshot (freshness.status === 'current')
    const currentResult = {
      ...pred,
      currentMarketBenchmark: {
        ...pred.currentMarketBenchmark!,
        isStaleSnapshot: false,
        staleNotice: null,
        daysSinceSnapshot: 1,
      },
    };
    const currentInteractiveHtml = renderToStaticMarkup(
      React.createElement(InteractiveAiRentPredictor, {
        modelInfo: getMlModelSummary(),
        defaultLocality: 'Indiranagar',
        initialResult: currentResult,
        marketFreshness: { status: 'current' },
      })
    );
    assert.ok(currentInteractiveHtml.includes('Current RentWise Benchmark'));
    assert.ok(currentInteractiveHtml.includes('Current Median'));
    assert.ok(!currentInteractiveHtml.includes('Latest Available Market Snapshot'));
    assert.ok(!currentInteractiveHtml.includes('Stale Snapshot Notice:'));
  });
});
