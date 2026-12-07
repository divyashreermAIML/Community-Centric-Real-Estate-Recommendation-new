/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { INITIAL_PROPERTIES } from '../../data/initialProperties.ts';
import { ILLUSTRATIVE_DEMO_PROPERTIES } from '../../data/illustrativeDemoProperties.ts';
import { COMPARATIVE_SAMPLE_PROPERTIES } from '../../data/comparativeSampleProperties.ts';
import {
  calculatePropertySuitability,
  DEFAULT_MCDA_WEIGHTS,
  evaluateRecommendations,
  OVER_BUDGET_ALTERNATIVES_NOTICE,
  rankProperties,
} from '../../utils/recommendationEngine.ts';
import { processBengaluruDataset, mapBengaluruCsvRowToProperty } from '../bengaluruDataset.ts';
import { RecommendationPage } from '../../pages/RecommendationPage.tsx';
import type { Property, RecommendationPreferences } from '../../types/property.ts';

const PUBLIC_PROPS = INITIAL_PROPERTIES.filter(
  (p) => p.isPublished === true && p.approvalStatus === 'approved'
);

test('MCDA Strict Eligibility, BHK/Furnishing, Community Threshold & Unknown Data Suite', async (t) => {
  await t.test('Scenario 1: Student PG with ₹8,000 budget returns 0 exact matches and labels ₹9,500 PG as over budget', () => {
    const prefs: RecommendationPreferences = {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'All Localities',
      minBudget: 5000,
      maxBudget: 8000,
      maxDistanceKm: 1.5,
      requiredAmenities: ['High-Speed WiFi', 'Food / 3 Meals Included', 'Power Backup'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const evalRes = evaluateRecommendations(INITIAL_PROPERTIES, prefs);
    assert.equal(evalRes.hasExactMatches, false);
    assert.equal(evalRes.exactMatches.length, 0);
    assert.equal(evalRes.alternativesMessage, OVER_BUDGET_ALTERNATIVES_NOTICE);

    // Only PROP-BLR-003 (₹9,500) is within +50% (<= ₹12,000); ₹12.8k and ₹14.5k are far over budget
    assert.equal(evalRes.nearbyAlternatives.length, 1);
    const alt = evalRes.nearbyAlternatives[0];
    assert.equal(alt.property.id, 'PROP-BLR-003');
    assert.equal(alt.matchType, 'over_budget_alternative');
    assert.equal(alt.budgetExcessAmount, 1500);
    assert.ok(alt.mismatchReasons.some((r) => r.includes('₹1,500')));
    assert.equal(alt.communityDataStatus, 'sample');
    assert.match(alt.communityStatusLabel, /Illustrative Sample Score/i);
  });

  await t.test('Scenario 2: Working professional seeking Furnished 1 BHK at ₹15,000 sees 0 exact matches and no far-over-budget 2/3 BHKs', () => {
    const prefs: RecommendationPreferences = {
      userType: 'Working Professional',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 10000,
      maxBudget: 15000,
      maxDistanceKm: 3.0,
      requiredAmenities: ['High-Speed WiFi', 'Power Backup', 'Air Conditioning', 'Covered Parking'],
      requiresMetro: true,
      minCommunityScore: 75,
      preferredBhk: '1 BHK',
      preferredFurnishing: 'Furnished',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const evalRes = evaluateRecommendations(INITIAL_PROPERTIES, prefs);
    assert.equal(evalRes.hasExactMatches, false);
    assert.equal(evalRes.exactMatches.length, 0);
    assert.equal(evalRes.nearbyAlternatives.length, 0);
    assert.ok(evalRes.emptyReason?.includes('1 BHK'));
    assert.ok(evalRes.emptyReason?.includes('₹15,000'));
  });

  await t.test('Scenario 3: Family seeking 2 BHK at ₹25,000 excludes over-budget 2 BHK from exact matches and excludes 3 BHKs', () => {
    const prefs: RecommendationPreferences = {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 15000,
      maxBudget: 25000,
      maxDistanceKm: 4.0,
      requiredAmenities: ['Power Backup', '24/7 Security & CCTV', 'Covered Parking', 'Elevator', 'Gym Access'],
      requiresMetro: true,
      minCommunityScore: 75,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const evalRes = evaluateRecommendations(INITIAL_PROPERTIES, prefs);
    assert.equal(evalRes.hasExactMatches, false);
    assert.equal(evalRes.exactMatches.length, 0);
    assert.equal(evalRes.alternativesMessage, OVER_BUDGET_ALTERNATIVES_NOTICE);

    // Only PROP-BLR-007 (2 BHK, ₹36,000, +44%) is within +50% (<= ₹37,500); 3 BHKs and ₹42k are excluded
    assert.equal(evalRes.nearbyAlternatives.length, 1);
    assert.equal(evalRes.nearbyAlternatives[0].property.id, 'PROP-BLR-007');
    assert.equal(evalRes.nearbyAlternatives[0].extractedBhk, 2);
    assert.equal(evalRes.nearbyAlternatives[0].budgetExcessAmount, 11000);
  });

  await t.test('Scenario 4: Budget-focused user (max ₹15,000) receives only affordable properties in ascending rent order', () => {
    const prefs: RecommendationPreferences = {
      userType: 'Working Professional',
      preferredCategory: 'All',
      targetLocality: 'All Localities',
      minBudget: 5000,
      maxBudget: 15000,
      maxDistanceKm: 5.0,
      requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
      requiresMetro: false,
      minCommunityScore: 60,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      weights: { budget: 50, location: 15, amenities: 15, transport: 10, community: 10 },
    };

    const ranked = rankProperties(INITIAL_PROPERTIES, prefs);
    assert.equal(ranked.length, 3);
    assert.deepEqual(
      ranked.map((r) => r.property.id),
      ['PROP-BLR-003', 'PROP-BLR-002', 'PROP-BLR-001']
    );
    assert.ok(ranked.every((r) => r.property.rent <= 15000));
  });

  await t.test('Scenario 5: Community-focused user strictly enforces minCommunityScore=90, excludes <90 & unknown, and matches UI', () => {
    const prefs: RecommendationPreferences = {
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

    const unknownCommunityProp: Property = {
      ...PUBLIC_PROPS[0],
      id: 'PROP-TEST-UNKNOWN-COMM',
      name: 'Unknown Community Test Residence',
      rent: 30000,
      communityScore: 0,
      communityBreakdown: {
        safetyAndLighting: 0,
        walkabilityAndTransit: 0,
        socialAndDining: 0,
        civicInfrastructure: 0,
        noiseAndCleanliness: 0,
        status: 'unknown',
      },
      sourceDetails: {
        sourceCategory: 'owner_submitted',
        sourceName: 'Owner Submitted',
        communityDataStatus: 'unknown',
      },
    };

    const evalRes = evaluateRecommendations([...INITIAL_PROPERTIES, unknownCommunityProp], prefs);
    assert.equal(evalRes.hasExactMatches, true);
    const ranked = evalRes.exactMatches;
    const ids = ranked.map((r) => r.property.id);

    // Every returned exact match MUST have a known community score >= 90
    assert.deepEqual(ids, ['PROP-BLR-005', 'PROP-BLR-008', 'PROP-BLR-006', 'PROP-BLR-003']);
    assert.ok(!ids.includes('PROP-BLR-007'), 'PROP-BLR-007 (communityScore 88) must be excluded');
    assert.ok(!ids.includes('PROP-BLR-001'), 'PROP-BLR-001 (communityScore 89) must be excluded');
    assert.ok(!ids.includes('PROP-BLR-002'), 'PROP-BLR-002 (communityScore 86) must be excluded');
    assert.ok(!ids.includes('PROP-TEST-UNKNOWN-COMM'), 'Unknown community property must be excluded');
    assert.ok(ranked.every((r) => !r.breakdown.community.isUnknown && r.property.communityScore >= 90));
    assert.ok(ranked.every((r) => r.communityDataStatus === 'sample'));
    assert.ok(ranked.every((r) => r.matchType === 'exact'));

    // Verify RecommendationPage UI displays the exact same filtered Scenario 5 properties
    const uiHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: [...PUBLIC_PROPS, unknownCommunityProp],
        preferences: prefs,
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );

    assert.ok(uiHtml.includes('Exact Matching Recommendations (4)'));
    assert.ok(uiHtml.includes('Brigade Gateway Elegance 2BHK'));
    assert.ok(uiHtml.includes('Jayanagar Heritage Villa Portion 3BHK'));
    assert.ok(uiHtml.includes('Indiranagar Green Terrace 3BHK'));
    assert.ok(uiHtml.includes('Vidyarthi Heritage PG Residence'));
    assert.ok(!uiHtml.includes('Prestige Shantiniketan Serene 2BHK'));
    assert.ok(!uiHtml.includes('Stanza Habitat Premium Student PG'));
    assert.ok(!uiHtml.includes('GreenNest Scholars Co-Living PG'));
    assert.ok(!uiHtml.includes('Unknown Community Test Residence'));
  });

  await t.test('Over-budget alternatives strictly obey BHK, furnishing, and minCommunityScore filters', () => {
    // At maxBudget 25k + 2 BHK + minCommunityScore 90:
    // PROP-BLR-007 (2 BHK, ₹36,000, communityScore 88) is within +50% budget,
    // yet MUST be excluded from alternatives because 88 < 90.
    const commStrictEval = evaluateRecommendations(INITIAL_PROPERTIES, {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 15000,
      maxBudget: 25000,
      maxDistanceKm: 4.0,
      requiredAmenities: ['Power Backup'],
      requiresMetro: false,
      minCommunityScore: 90,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(commStrictEval.exactMatches.length, 0);
    assert.equal(commStrictEval.nearbyAlternatives.length, 0);

    // At maxBudget 25k + 2 BHK + Furnished:
    // PROP-BLR-007 is Semi-Furnished, so it MUST be excluded from alternatives.
    const furnishingStrictEval = evaluateRecommendations(INITIAL_PROPERTIES, {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 15000,
      maxBudget: 25000,
      maxDistanceKm: 4.0,
      requiredAmenities: ['Power Backup'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Furnished',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(furnishingStrictEval.exactMatches.length, 0);
    assert.equal(furnishingStrictEval.nearbyAlternatives.length, 0);
  });

  await t.test('Furnishing filter distinguishes Fully Furnished from Semi-Furnished Residential homes', () => {
    const prefs: RecommendationPreferences = {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 10000,
      maxBudget: 65000,
      maxDistanceKm: 5.0,
      requiredAmenities: ['Power Backup'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: 'Any',
      preferredFurnishing: 'Furnished',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const ranked = rankProperties(INITIAL_PROPERTIES, prefs);
    assert.equal(ranked.length, 1);
    assert.equal(ranked[0].property.id, 'PROP-BLR-006');
    assert.equal(ranked[0].property.specs.furnishing, 'Fully Furnished');
  });

  await t.test('Unknown data neither rewards nor penalizes property and re-normalizes evaluated weights', () => {
    const partialVerifiedOwnerProp: Property = {
      ...PUBLIC_PROPS[0],
      id: 'PROP-OWNER-PARTIAL',
      ownerId: 'owner-1',
      isSample: false,
      dataSourceType: 'verified',
      verificationStatus: 'Verified',
      approvalStatus: 'approved',
      isPublished: true,
      rent: 12000,
      deposit: -1,
      coordinates: [0, 0],
      distance: -1,
      communityScore: 0,
      communityBreakdown: {
        safetyAndLighting: 0,
        walkabilityAndTransit: 0,
        socialAndDining: 0,
        civicInfrastructure: 0,
        noiseAndCleanliness: 0,
        status: 'unknown',
      },
      transport: {
        metroConnectivity: false,
        nearestMetroStation: 'Unknown',
        distanceToMetroKm: -1,
        busStopProximity: 'Unknown',
        cabsAvailability: 'Moderate',
        transportDataStatus: 'unknown',
      },
      sourceDetails: {
        sourceCategory: 'owner_submitted',
        sourceName: 'Owner Submitted',
        communityDataStatus: 'unknown',
      },
    };

    const prefs: RecommendationPreferences = {
      userType: 'Student',
      preferredCategory: 'All',
      targetLocality: 'All Localities',
      minBudget: 6000,
      maxBudget: 15000,
      maxDistanceKm: 3.0,
      requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
      requiresMetro: false,
      minCommunityScore: 0,
      weights: { budget: 30, location: 25, amenities: 20, transport: 15, community: 10 },
    };

    const res = calculatePropertySuitability(partialVerifiedOwnerProp, prefs);
    // Only budget (30) and amenities (20) are known -> normalized to 60% and 40% (100% total)
    assert.equal(res.breakdown.location.rawScore, null);
    assert.equal(res.breakdown.location.isUnknown, true);
    assert.equal(res.breakdown.location.weightPercentage, 0);
    assert.equal(res.breakdown.transport.rawScore, null);
    assert.equal(res.breakdown.transport.weightPercentage, 0);
    assert.equal(res.breakdown.community.rawScore, null);
    assert.equal(res.breakdown.community.weightPercentage, 0);
    assert.equal(res.breakdown.budget.weightPercentage, 60);
    assert.equal(res.breakdown.amenities.weightPercentage, 40);
    assert.ok(res.suitabilityScore >= 90, 'Known budget+amenities score must not be dragged down by fake 0s');
    assert.ok(res.unknownFactors.some((u) => /deposit/i.test(u)));
    assert.ok(res.unknownFactors.some((u) => /community/i.test(u)));

    // Historical dataset records remain strictly excluded
    const { cleanedRows } = processBengaluruDataset({ writeCleanedCsv: false });
    const historicalProps = cleanedRows.slice(0, 10).map((r) => mapBengaluruCsvRowToProperty(r));
    assert.equal(rankProperties(historicalProps, prefs).length, 0);
  });

  await t.test('RecommendationPage renders exact budget controls and Over-Budget Alternatives cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: PUBLIC_PROPS,
        preferences: {
          userType: 'Student',
          preferredCategory: 'Student PG',
          targetLocality: 'All Localities',
          minBudget: 5000,
          maxBudget: 8000,
          maxDistanceKm: 1.5,
          requiredAmenities: ['High-Speed WiFi', 'Food / 3 Meals Included', 'Power Backup'],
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

    assert.ok(html.includes('No Exact Matches Found'));
    assert.ok(html.includes(OVER_BUDGET_ALTERNATIVES_NOTICE));
    assert.ok(html.includes('Over-Budget Alternative #1'));
    assert.ok(html.includes('Minimum monthly budget'));
    assert.ok(html.includes('Maximum monthly budget'));
  });

  await t.test('Expanded comparative catalog returns >= 2 exact matches across Residential, Student PG, and Commercial without BHK leakage', () => {
    const fullPublicCatalog = [
      ...PUBLIC_PROPS,
      ...ILLUSTRATIVE_DEMO_PROPERTIES,
      ...COMPARATIVE_SAMPLE_PROPERTIES,
    ];

    const resEval = evaluateRecommendations(fullPublicCatalog, {
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality: 'All Localities',
      minBudget: 25000,
      maxBudget: 45000,
      maxDistanceKm: 3.0,
      requiredAmenities: ['Power Backup', 'Covered Parking'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(resEval.hasExactMatches, true);
    assert.ok(resEval.exactMatches.length >= 4);
    assert.ok(resEval.exactMatches.every((r) => r.property.category === 'Residential'));

    // Student PG & Commercial must ignore preferredBhk='2 BHK' if passed in prefs
    const pgEval = evaluateRecommendations(fullPublicCatalog, {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'All Localities',
      minBudget: 8000,
      maxBudget: 15000,
      maxDistanceKm: 3.0,
      requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(pgEval.hasExactMatches, true);
    assert.ok(pgEval.exactMatches.length >= 6);
    assert.ok(pgEval.exactMatches.every((r) => r.property.category === 'Student PG'));

    const commEval = evaluateRecommendations(fullPublicCatalog, {
      userType: 'Startup / Business',
      preferredCategory: 'Commercial',
      targetLocality: 'Koramangala',
      minBudget: 40000,
      maxBudget: 120000,
      maxDistanceKm: 3.0,
      requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
      requiresMetro: false,
      minCommunityScore: 75,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.equal(commEval.hasExactMatches, true);
    assert.ok(commEval.exactMatches.length >= 2);
    assert.ok(commEval.exactMatches.every((r) => r.property.category === 'Commercial'));
  });

  await t.test('Strict locality filtering: Whitefield (and normalized spelling variants) excludes Malleshwaram, BTM Layout, Indiranagar & hub-mention false positives', () => {
    const fullPublicCatalog = [
      ...PUBLIC_PROPS,
      ...ILLUSTRATIVE_DEMO_PROPERTIES,
      ...COMPARATIVE_SAMPLE_PROPERTIES,
    ];

    for (const localityInput of ['Whitefield', '  white field  ', 'WHITEFIELD']) {
      const evalRes = evaluateRecommendations(fullPublicCatalog, {
        userType: 'Working Professional',
        preferredCategory: 'All',
        targetLocality: localityInput,
        minBudget: 0,
        maxBudget: 250000,
        maxDistanceKm: 5.0,
        requiredAmenities: [],
        requiresMetro: false,
        minCommunityScore: 0,
        preferredBhk: 'Any',
        preferredFurnishing: 'Any',
        strictLocality: true,
        strictCategory: true,
        strictBudget: true,
        weights: { ...DEFAULT_MCDA_WEIGHTS },
      });

      assert.ok(evalRes.exactMatches.length > 0, `Whitefield exact matches expected for "${localityInput}"`);
      assert.ok(
        evalRes.exactMatches.every((r) => r.property.locality === 'Whitefield'),
        'Exact matches must strictly contain Whitefield properties only'
      );
      const excludedLocalities = ['Malleshwaram', 'BTM Layout', 'Indiranagar', 'Koramangala', 'HSR Layout'];
      for (const otherLoc of excludedLocalities) {
        assert.equal(
          evalRes.exactMatches.some((r) => r.property.locality === otherLoc),
          false,
          `${otherLoc} must NEVER appear in Whitefield exact matches`
        );
      }
      assert.equal(evalRes.relaxedAlternatives.length, 0);
    }

    // Cross-locality mention inside nearestHub (e.g. Koramangala property referencing HSR or Bellandur) must NOT match HSR Layout / Bellandur strictly
    const hsrStrict = evaluateRecommendations(fullPublicCatalog, {
      userType: 'Student',
      preferredCategory: 'All',
      targetLocality: 'HSR Layout',
      minBudget: 0,
      maxBudget: 250000,
      maxDistanceKm: 5.0,
      requiredAmenities: [],
      requiresMetro: false,
      minCommunityScore: 0,
      strictLocality: true,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });
    assert.ok(hsrStrict.exactMatches.every((r) => r.property.locality === 'HSR Layout'));
  });

  await t.test('Strict Student PG category filtering excludes Residential 1BHK and labels relaxed alternatives separately', () => {
    const whitefieldRes1Bhk: Property = {
      ...PUBLIC_PROPS.find((p) => p.category === 'Residential')!,
      id: 'PROP-WF-1BHK-STRICT-TEST',
      name: 'Whitefield Oakwood 1BHK Flat',
      category: 'Residential',
      locality: 'Whitefield',
      location: 'ITPL Main Road, Whitefield, Bengaluru',
      rent: 12000,
      communityScore: 88,
      approvalStatus: 'approved',
      isPublished: true,
      specs: {
        areaSqFt: 620,
        occupancyOrType: '1 BHK Apartment',
        residentialBhk: '1 BHK',
        furnishing: 'Semi-Furnished',
      },
    };
    const testCatalog = [...PUBLIC_PROPS, ...ILLUSTRATIVE_DEMO_PROPERTIES, whitefieldRes1Bhk];

    // Strict Student PG + Whitefield where only Residential exists -> 0 exact matches (no 1BHK leakage!)
    const strictPgWf = evaluateRecommendations(testCatalog, {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'Whitefield',
      minBudget: 4000,
      maxBudget: 15000,
      maxDistanceKm: 5.0,
      requiredAmenities: [],
      requiresMetro: false,
      minCommunityScore: 70,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      strictLocality: true,
      strictCategory: true,
      strictBudget: true,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });

    assert.equal(strictPgWf.exactMatches.length, 0);
    assert.equal(strictPgWf.nearbyAlternatives.length, 0);
    assert.equal(strictPgWf.relaxedAlternatives.length, 0);
    assert.ok(strictPgWf.emptyReason?.includes('Whitefield'));

    // When user explicitly relaxes category constraint, Whitefield 1BHK appears ONLY in relaxedAlternatives with explanation
    const relaxedCatPgWf = evaluateRecommendations(testCatalog, {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'Whitefield',
      minBudget: 4000,
      maxBudget: 15000,
      maxDistanceKm: 5.0,
      requiredAmenities: [],
      requiresMetro: false,
      minCommunityScore: 70,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      strictLocality: true,
      strictCategory: false,
      strictBudget: true,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });

    assert.equal(relaxedCatPgWf.exactMatches.length, 0);
    assert.equal(relaxedCatPgWf.relaxedAlternatives.length, 1);
    assert.equal(relaxedCatPgWf.relaxedAlternatives[0].property.id, 'PROP-WF-1BHK-STRICT-TEST');
    assert.equal(relaxedCatPgWf.relaxedAlternatives[0].matchType, 'partial_alternative');
    assert.ok(
      relaxedCatPgWf.relaxedAlternatives[0].relaxedConstraints?.some((c) => /Category relaxed/i.test(c))
    );

    const relaxedHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: testCatalog,
        preferences: {
          userType: 'Student',
          preferredCategory: 'Student PG',
          targetLocality: 'Whitefield',
          minBudget: 4000,
          maxBudget: 15000,
          maxDistanceKm: 5.0,
          requiredAmenities: [],
          requiresMetro: false,
          minCommunityScore: 70,
          preferredBhk: 'Any',
          preferredFurnishing: 'Any',
          strictLocality: true,
          strictCategory: false,
          strictBudget: true,
          weights: { ...DEFAULT_MCDA_WEIGHTS },
        },
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(relaxedHtml.includes('No Exact Matches Found'));
    assert.ok(relaxedHtml.includes('Relaxed Alternatives (1)'));
    assert.ok(relaxedHtml.includes('Category relaxed'));
  });

  await t.test('Strict ₹10,000 maxBudget regression check never admits over-budget properties into exactMatches', () => {
    const fullPublicCatalog = [
      ...PUBLIC_PROPS,
      ...ILLUSTRATIVE_DEMO_PROPERTIES,
      ...COMPARATIVE_SAMPLE_PROPERTIES,
    ];
    const res = evaluateRecommendations(fullPublicCatalog, {
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality: 'All Localities',
      minBudget: 4000,
      maxBudget: 10000,
      maxDistanceKm: 5.0,
      requiredAmenities: [],
      requiresMetro: false,
      minCommunityScore: 75,
      strictLocality: true,
      strictCategory: true,
      strictBudget: true,
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    });

    assert.ok(res.exactMatches.every((r) => r.property.rent <= 10000));
    assert.ok(res.exactMatches.every((r) => r.property.category === 'Student PG'));
  });
});
