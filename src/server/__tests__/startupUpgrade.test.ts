/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';

process.env.CREDS_DISABLE_AUTOSTART = 'true';
if (!process.env.ADMIN_INVITE_CODE) {
  process.env.ADMIN_INVITE_CODE = 'TEST-ADMIN-INVITE-STARTUP';
}

import { resolveWritableDataDir } from '../dataDir.ts';
import { checkSupabaseReady, getSupabaseAdmin } from '../supabaseClient.ts';
import {
  getStoredProperties,
  getFullMarketplaceFallbackProperties,
  getMarketplaceSampleProperties,
} from '../../utils/storage.ts';
import { filterPropertiesForSearch } from '../../utils/amenities.ts';
import {
  calculatePropertySuitability,
  DEFAULT_MCDA_WEIGHTS,
  evaluateRecommendations,
} from '../../utils/recommendationEngine.ts';
import {
  calculateBuyerFinancialEstimate,
  calculateInvestorRoiModel,
  findComparablePropertiesForIntelligence,
} from '../../utils/investmentRoi.ts';
import { buildLocalityIntelligenceSnapshot } from '../../utils/localityIntelligence.ts';
import {
  getDisplayPriceInfo,
  getPropertyVirtualTour,
  MARKETPLACE_CATEGORIES,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from '../../utils/marketplaceHelpers.ts';
import { isVerifiedProperty } from '../../utils/propertySource.ts';
import type { Property, RecommendationPreferences } from '../../types/property.ts';

let server: http.Server;
let closeSessionStore: (() => Promise<void>) | undefined;
let baseUrl = '';

const FILES_TO_SNAPSHOT = [
  'users.json',
  'properties.json',
  'verification_logs.json',
  'enquiries.json',
  'feedback.json',
  'user_feedback.json',
  'sessions.json',
  'user_preferences.json',
];
const fileSnapshots = new Map<string, string | null>();
const createdSupabaseUserIds: string[] = [];
const createdSupabasePropertyIds: string[] = [];
const createdSupabaseFeedbackIds: string[] = [];

async function apiRequest(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

before(async () => {
  const dataDir = resolveWritableDataDir();
  if (dataDir) {
    for (const name of FILES_TO_SNAPSHOT) {
      const filePath = path.join(dataDir, name);
      fileSnapshots.set(
        filePath,
        fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null
      );
    }
  }

  const { createApp } = await import('../../../server.ts');
  const app = await createApp({ skipFrontendMiddleware: true });
  closeSessionStore = app.locals.closeSessionStore as (() => Promise<void>) | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await closeSessionStore?.();

  const dbReady = await checkSupabaseReady();
  if (dbReady.configured && dbReady.schemaReady) {
    const admin = getSupabaseAdmin();
    if (admin) {
      if (createdSupabaseFeedbackIds.length > 0) {
        await admin.from('user_feedback').delete().in('id', createdSupabaseFeedbackIds);
      }
      if (createdSupabasePropertyIds.length > 0) {
        await admin.from('properties').delete().in('id', createdSupabasePropertyIds);
      }
      if (createdSupabaseUserIds.length > 0) {
        await admin.from('users').delete().in('id', createdSupabaseUserIds);
      }
    }
  }

  for (const [filePath, previousContent] of fileSnapshots.entries()) {
    if (previousContent === null) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      fs.writeFileSync(filePath, previousContent, { mode: 0o600 });
    }
  }
});

test('CivicRealms BLR Startup Upgrade Verification Suite', async (t) => {
  const fullCatalog = getFullMarketplaceFallbackProperties();
  const sampleMarketplace = getMarketplaceSampleProperties();

  await t.test('1. Preserves core 49 catalog and adds 12 honest marketplace expansion listings', () => {
    const core = getStoredProperties();
    assert.equal(core.length, 49);
    assert.equal(sampleMarketplace.length, 12);
    assert.equal(fullCatalog.length, 61);

    // Every new marketplace sample must never be falsely labelled Verified
    for (const item of sampleMarketplace) {
      assert.equal(item.isSample, true);
      assert.equal(isVerifiedProperty(item), false);
      const tour = getPropertyVirtualTour(item);
      assert.equal(tour.isSampleMedia, true);
      assert.match(tour.label, /Sample Media/i);
    }

    // All 7 marketplace segments have at least one published listing
    const coveredSegments = new Set(fullCatalog.map((p) => resolveMarketplaceCategory(p)));
    for (const seg of MARKETPLACE_CATEGORIES) {
      assert.equal(
        coveredSegments.has(seg),
        true,
        `Expected marketplace segment "${seg}" to be represented in catalog`
      );
    }
  });

  await t.test('2. Rent vs Buy search filtering and 7-segment marketplace filtering work accurately', () => {
    const buyOnly = filterPropertiesForSearch(fullCatalog, { transactionType: 'Buy' });
    assert.ok(buyOnly.matchedProperties.length >= 6);
    for (const item of buyOnly.matchedProperties) {
      assert.equal(resolveTransactionType(item), 'Buy');
      const priceInfo = getDisplayPriceInfo(item);
      assert.equal(priceInfo.transactionType, 'Buy');
      assert.equal(priceInfo.unitLabel, 'Asking Price');
    }

    const plots = filterPropertiesForSearch(fullCatalog, {
      marketplaceCategory: 'Plots & Land',
    });
    assert.ok(plots.matchedProperties.length >= 2);
    for (const plot of plots.matchedProperties) {
      assert.equal(resolveMarketplaceCategory(plot), 'Plots & Land');
    }

    const industrial = filterPropertiesForSearch(fullCatalog, {
      marketplaceCategory: 'Industrial Properties',
    });
    assert.ok(industrial.matchedProperties.length >= 1);
  });

  await t.test('3. MCDA ranking respects Buy/Sale pricing, includes explainableSummary, and blocks 2022 Rental RF on Buy/Plots/Industrial', () => {
    const fakeRentalRfPrediction = {
      predictedRent: 28000,
      predictionInterval: { low: 24000, high: 32000, method: 'RF quantile' },
      actualRent: 25000,
      differenceAmount: -3000,
      differencePercent: -10.7,
      valuationStatus: 'below_estimate' as const,
      valuationLabel: 'Test mock',
      domainApplicability: 'direct_residential' as const,
      domainNote: 'Direct domain match',
      localityMatchedInTraining: true,
      localityMatchLabel: 'Koramangala',
      usedDefaultsForMissing: [],
      topFeatureContributions: [],
      modelName: 'Random Forest Regressor',
      modelMetrics: {
        modelId: 'random_forest' as const,
        modelName: 'Random Forest Regressor',
        maeInr: 4500,
        rmseInr: 6200,
        r2Score: 0.78,
        logRmse: 0.25,
        logR2Score: 0.8,
        medianAeInr: 3800,
        isPrimaryProduction: true,
      },
      modelComparison: [],
      globalFeatureImportances: [],
      datasetInfo: {
        totalRecords: 879,
        trainCount: 703,
        testCount: 176,
        dateRange: { earliest: '2022-04-13', latest: '2022-07-11' },
      },
      currentMarketBenchmark: null,
      disclaimer: '2022 sample',
    };

    const buyProp = fullCatalog.find(
      (p) => resolveTransactionType(p) === 'Buy' && resolveMarketplaceCategory(p) === 'Independent Houses & Villas'
    );
    assert.ok(buyProp, 'Expected a Buy villa listing in catalog');

    const buyPrefs: RecommendationPreferences = {
      userType: 'Working Professional',
      targetLocality: buyProp!.locality,
      preferredCategory: 'Residential',
      preferredTransactionType: 'Buy',
      preferredMarketplaceCategory: 'Independent Houses & Villas',
      minBudget: 5_000_000,
      maxBudget: 50_000_000,
      maxDistanceKm: 10,
      requiresMetro: false,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      requiredAmenities: [],
      minCommunityScore: 60,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const buyResult = calculatePropertySuitability(buyProp!, buyPrefs, fakeRentalRfPrediction);
    assert.equal(buyResult.mlValuation, undefined, '2022 Rental RF must never value Buy properties');
    assert.equal(buyResult.currentMarketComparison, null, 'Rental median benchmark must not apply to Buy');
    assert.ok(buyResult.explainableSummary, 'Expected structured explainableSummary');
    assert.ok(buyResult.explainableSummary!.narrative.length > 10);
    assert.ok(buyResult.explainableSummary!.confidenceLevel);

    const evalOut = evaluateRecommendations(fullCatalog, buyPrefs);
    assert.ok(evalOut.exactMatches.length >= 1);
    for (const r of evalOut.exactMatches) {
      assert.equal(resolveTransactionType(r.property), 'Buy');
    }
  });

  await t.test('4. Investment ROI & Locality Intelligence calculators produce honest outputs without fabricating missing data', () => {
    const buyer = calculateBuyerFinancialEstimate({
      propertyPriceInr: 12_000_000,
      downPaymentPercent: 20,
      annualInterestRatePercent: 8.6,
      tenureYears: 20,
      areaSqFt: 1600,
    });
    assert.equal(buyer.downPaymentInr, 2_400_000);
    assert.equal(buyer.loanAmountInr, 9_600_000);
    assert.ok(buyer.monthlyEmiInr > 80_000 && buyer.monthlyEmiInr < 90_000);
    assert.equal(buyer.estimatedStampDutyInr, 600_000);
    assert.equal(buyer.estimatedRegistrationInr, 120_000);
    assert.equal(buyer.pricePerSqFtInr, 7500);

    const roi = calculateInvestorRoiModel({
      purchasePriceInr: 12_000_000,
      downPaymentPercent: 25,
      loanInterestRatePercent: 8.6,
      loanTenureYears: 20,
      expectedMonthlyRentInr: 45_000,
      occupancyRatePercent: 92,
      annualMaintenanceAndTaxInr: 48_000,
      expectedAnnualAppreciationPercent: 6,
    });
    assert.equal(roi.grossAnnualRentInr, 540_000);
    assert.equal(roi.grossRentalYieldPercent, 4.5);
    assert.equal(roi.scenarios.length, 3);
    assert.ok(roi.fiveYearProjectedPropertyValueInr > 15_000_000);

    const emptyCorridor = buildLocalityIntelligenceSnapshot('Unknown Locality XYZ', fullCatalog);
    assert.equal(emptyCorridor.hasMeasuredData, false);
    assert.equal(emptyCorridor.medianRentInr, null);
    assert.equal(emptyCorridor.avgCommunityScore, null);
    assert.equal(emptyCorridor.nearestMetroKm, null);

    const koraCorridor = buildLocalityIntelligenceSnapshot('Koramangala', fullCatalog);
    assert.equal(koraCorridor.hasMeasuredData, true);
    assert.ok(koraCorridor.activeListingsCount > 0);
    assert.ok(koraCorridor.medianRentInr && koraCorridor.medianRentInr > 0);

    const comparables = findComparablePropertiesForIntelligence(fullCatalog, fullCatalog[0]);
    assert.ok(comparables.length <= 4);
    assert.equal(comparables.some((c) => c.id === fullCatalog[0].id), false);
  });

  await t.test('5. Backend APIs: onboarding, saved watchlist, property views, listing reports, and Admin platform analytics RBAC', async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    const seekerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Startup Seeker',
        email: `seeker-${suffix}@example.com`,
        password: 'Password123!',
        role: 'user',
      },
    });
    assert.equal(seekerRes.status, 201);
    const seekerToken = seekerRes.data.sessionToken as string;
    createdSupabaseUserIds.push(seekerRes.data.user.id);

    const providerRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Builder Partner',
        email: `builder-${suffix}@example.com`,
        password: 'Password123!',
        role: 'owner',
        providerAccountType: 'Builder / Developer',
      },
    });
    assert.equal(providerRes.status, 201);
    assert.equal(providerRes.data.user.providerAccountType, 'Builder / Developer');
    const providerToken = providerRes.data.sessionToken as string;
    createdSupabaseUserIds.push(providerRes.data.user.id);

    const adminRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Platform Admin',
        email: `admin-${suffix}@example.com`,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: process.env.ADMIN_INVITE_CODE,
      },
    });
    assert.equal(adminRes.status, 201);
    const adminToken = adminRes.data.sessionToken as string;
    createdSupabaseUserIds.push(adminRes.data.user.id);

    // Save onboarding preferences
    const onboardingRes = await apiRequest('/api/auth/onboarding', {
      method: 'PATCH',
      token: seekerToken,
      body: {
        completed: true,
        selectedPurposes: ['Buy', 'Invest'],
        selectedCategories: ['Plots & Land', 'Residential Apartments'],
        minBudget: 4_000_000,
        maxBudget: 18_000_000,
        preferredLocalities: ['Yelahanka', 'Whitefield'],
        preferredBhk: '3 BHK',
        preferredFurnishing: 'Any',
        preferredAmenities: ['Gated Security', 'Power Backup'],
        commutePreference: 'Metro Priority',
      },
    });
    assert.equal(onboardingRes.status, 200);
    assert.equal(onboardingRes.data.onboardingPreferences.completed, true);
    assert.deepEqual(onboardingRes.data.onboardingPreferences.preferredLocalities, [
      'Yelahanka',
      'Whitefield',
    ]);

    // Toggle saved property watchlist
    const saveOnRes = await apiRequest('/api/saved-properties/toggle', {
      method: 'POST',
      token: seekerToken,
      body: { propertyId: 'PROP-BLR-001' },
    });
    assert.equal(saveOnRes.status, 200);
    assert.equal(saveOnRes.data.saved, true);
    assert.equal(saveOnRes.data.savedPropertyIds.includes('PROP-BLR-001'), true);

    const meRes = await apiRequest('/api/auth/me', { token: seekerToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.savedPropertyIds.includes('PROP-BLR-001'), true);
    assert.equal(meRes.data.user.onboardingPreferences.completed, true);

    // Toggle off
    const saveOffRes = await apiRequest('/api/saved-properties/toggle', {
      method: 'POST',
      token: seekerToken,
      body: { propertyId: 'PROP-BLR-001' },
    });
    assert.equal(saveOffRes.status, 200);
    assert.equal(saveOffRes.data.saved, false);

    // View counter + Provider view counts endpoint
    const viewRes = await apiRequest('/api/properties/PROP-BLR-001/view', {
      method: 'POST',
    });
    assert.equal(viewRes.status, 200);
    assert.ok(viewRes.data.views >= 1);

    const seekerViewCountsDeny = await apiRequest('/api/manage/view-counts', {
      token: seekerToken,
    });
    assert.equal(seekerViewCountsDeny.status, 403);

    const providerViewCounts = await apiRequest('/api/manage/view-counts', {
      token: providerToken,
    });
    assert.equal(providerViewCounts.status, 200);
    assert.ok(providerViewCounts.data.viewsById['PROP-BLR-001'] >= 1);

    // Report listing
    const reportRes = await apiRequest('/api/properties/PROP-BLR-001/report', {
      method: 'POST',
      token: seekerToken,
      body: {
        reason: 'Pricing mismatch',
        details: 'Automated startup upgrade verification report.',
      },
    });
    assert.equal(reportRes.status, 201);
    assert.match(reportRes.data.report.message, /\[REPORTED LISTING\]/);
    if (reportRes.data.report?.id) {
      createdSupabaseFeedbackIds.push(reportRes.data.report.id);
    }

    // Admin Platform Analytics RBAC
    const seekerAnalyticsDeny = await apiRequest('/api/admin/platform-analytics', {
      token: seekerToken,
    });
    assert.equal(seekerAnalyticsDeny.status, 403);

    const providerAnalyticsDeny = await apiRequest('/api/admin/platform-analytics', {
      token: providerToken,
    });
    assert.equal(providerAnalyticsDeny.status, 403);

    const adminAnalyticsRes = await apiRequest('/api/admin/platform-analytics', {
      token: adminToken,
    });
    assert.equal(adminAnalyticsRes.status, 200);
    assert.ok(adminAnalyticsRes.data.users.onboardedSeekers >= 1);
    assert.ok(adminAnalyticsRes.data.listings.buyCount >= 6);
    assert.ok(adminAnalyticsRes.data.engagement.reportedListingCount >= 1);

    // Public API returns at least all core + expansion listings cleanly (no Buy listings corrupted)
    const publicRes = await apiRequest('/api/properties');
    assert.equal(publicRes.status, 200);
    const apiProps = (publicRes.data.properties || []) as Property[];
    assert.ok(apiProps.length >= 49);
  });
});
