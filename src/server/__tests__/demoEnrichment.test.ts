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
  getDefaultDepositMultiplierMonths,
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
  TRUSTWORTHY_BENGALURU_LOCALITY_CENTROIDS,
} from '../../utils/demoEnrichment.ts';
import {
  getFullMarketplaceFallbackProperties,
  getMarketplaceSampleProperties,
  getStoredProperties,
} from '../../utils/storage.ts';
import { DEFAULT_MCDA_WEIGHTS } from '../../utils/recommendationEngine.ts';
import {
  mapBengaluruCsvRowToProperty,
  processBengaluruDataset,
} from '../bengaluruDataset.ts';
import { getCurrentMarketSummary } from '../currentMarketDataset.ts';
import { DEFAULT_FALLBACK_IMAGE } from '../../utils/imageUtils.ts';
import { PropertyCard } from '../../components/common/PropertyCard.tsx';
import { ComparePage } from '../../pages/ComparePage.tsx';
import { SearchPage } from '../../pages/SearchPage.tsx';
import { RecommendationPage } from '../../pages/RecommendationPage.tsx';
import { PropertyIntelligencePage } from '../../pages/PropertyIntelligencePage.tsx';
import { ProvenanceLegend } from '../../components/common/ProvenanceLegend.tsx';
import type { Property, RecommendationPreferences } from '../../types/property.ts';

const PUBLIC_IMAGES_DIR = path.resolve(process.cwd(), 'public', 'images');

test('Demo Enrichment & Data-Trust Provenance Verification Suite', async (t) => {
  const fullCatalog = getFullMarketplaceFallbackProperties();
  const sampleCore = getStoredProperties();
  const marketplaceExpansion = getMarketplaceSampleProperties();

  const historicalCsvRecord = mapBengaluruCsvRowToProperty({
    postedOn: '2022-05-14',
    bhk: 2,
    rent: 26000,
    size: 1120,
    floor: '2 out of 4',
    areaType: 'Super Area',
    areaLocality: 'Koramangala 4th Block',
    city: 'Bangalore',
    furnishingStatus: 'Semi-Furnished',
    tenantPreferred: 'Bachelors/Family',
    bathroom: 2,
    pointOfContact: 'Contact Owner',
  });

  const verifiedCustomRentListing: Property = {
    ...fullCatalog.find((p) => p.id === 'PROP-BLR-001')!,
    id: 'GEN-BLR-TEST-VERIFIED-01',
    name: 'Verified Genuine Koramangala Residence',
    dataSourceType: 'verified',
    isSample: false,
    isCustomAdded: true,
    approvalStatus: 'approved',
    isPublished: true,
    verificationStatus: 'Verified',
    deposit: 120000,
    rent: 30000,
    coordinates: [12.9361, 77.6282],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    amenities: ['Power Backup', 'Covered Parking', 'Elevator', '24/7 Security & CCTV'],
    specs: {
      areaSqFt: 1180,
      occupancyOrType: '2 BHK Apartment',
      residentialBhk: '2 BHK',
      furnishing: 'Semi-Furnished',
      transactionType: 'Rent',
      marketplaceCategory: 'Residential Apartments',
    },
    sourceDetails: {
      sourceCategory: 'verified_source',
      sourceName: 'Verified Owner Inspection',
      submitterType: 'verified_partner',
      isGenuineManualImport: true,
      verificationNotes: 'Verified during automated fixture construction',
    },
  };

  await t.test('1. Community livability score (/10 rubric) respects demo, verified, and unavailable/historical bounds', () => {
    const demoSample = fullCatalog.find((p) => p.id === 'DEMO-BLR-001')!;
    const demoEnrich = getPropertyDemoEnrichment(demoSample);
    assert.equal(demoEnrich.community.available, true);
    assert.equal(demoEnrich.community.isIllustrativeDemo, true);
    assert.equal(demoEnrich.community.provenanceState, 'illustrative_demo');
    assert.equal(demoEnrich.community.label, 'Illustrative Demo Score');
    assert.ok(
      demoEnrich.community.scoreOutOfTen !== null &&
        demoEnrich.community.scoreOutOfTen >= 1 &&
        demoEnrich.community.scoreOutOfTen <= 10
    );
    assert.equal(demoEnrich.community.rubric.length, 4);
    assert.deepEqual(
      demoEnrich.community.rubric.map((r) => r.criterion),
      ['Connectivity', 'Nearby Facilities', 'Neighbourhood Convenience', 'Essential Services']
    );
    for (const item of demoEnrich.community.rubric) {
      assert.equal(item.maxPoints, 2.5);
      assert.ok(item.scoreOutOf25Tenths >= 0 && item.scoreOutOf25Tenths <= 2.5);
    }

    const verifiedEnrich = getPropertyDemoEnrichment(verifiedCustomRentListing);
    assert.equal(verifiedEnrich.community.available, true);
    assert.equal(verifiedEnrich.community.isIllustrativeDemo, false);
    assert.equal(verifiedEnrich.community.provenanceState, 'verified');
    assert.equal(verifiedEnrich.community.label, 'Verified Measurement');

    const historicalEnrich = getPropertyDemoEnrichment(historicalCsvRecord);
    assert.equal(historicalEnrich.community.available, false);
    assert.equal(historicalEnrich.community.scoreOutOfTen, null);
    assert.equal(historicalEnrich.community.provenanceState, 'historical');
    assert.match(historicalEnrich.community.label, /Unavailable/i);

    const unknownCommunityListing: Property = {
      ...verifiedCustomRentListing,
      id: 'GEN-BLR-TEST-UNKNOWN-COMM',
      communityScore: 0,
      sourceDetails: {
        sourceCategory: 'owner_submitted',
        sourceName: 'Test Admin Entry',
        submitterType: 'owner',
        verificationNotes: 'Community score omitted',
      },
    };
    const unknownEnrich = getPropertyDemoEnrichment(unknownCommunityListing);
    assert.equal(unknownEnrich.community.available, false);
    assert.equal(unknownEnrich.community.scoreOutOfTen, null);
    assert.equal(unknownEnrich.community.provenanceState, 'unavailable');
    assert.equal(unknownEnrich.community.label, 'Unavailable');
  });

  await t.test('2. GPS coordinates use trustworthy Bengaluru locality centroids or report Location coordinates unavailable', () => {
    const missingCoordsMappedDemo: Property = {
      ...fullCatalog.find((p) => p.id === 'PROP-BLR-001')!,
      locality: 'Koramangala',
      coordinates: [0, 0],
    };
    const mappedRes = getPropertyDemoEnrichment(missingCoordsMappedDemo);
    assert.equal(mappedRes.coordinates.available, true);
    assert.equal(mappedRes.coordinates.isApproximateLocalityCenter, true);
    assert.equal(mappedRes.coordinates.provenanceState, 'illustrative_demo');
    assert.deepEqual(mappedRes.coordinates.coordinates, [
      TRUSTWORTHY_BENGALURU_LOCALITY_CENTROIDS.Koramangala.lat,
      TRUSTWORTHY_BENGALURU_LOCALITY_CENTROIDS.Koramangala.lng,
    ]);
    assert.equal(
      mappedRes.coordinates.label,
      'Approximate locality location — not exact property coordinates'
    );

    const unmappedMissingCoordsDemo: Property = {
      ...fullCatalog.find((p) => p.id === 'PROP-BLR-001')!,
      locality: 'Unmapped Outer Village XYZ',
      coordinates: [0, 0],
    };
    const unmappedRes = getPropertyDemoEnrichment(unmappedMissingCoordsDemo);
    assert.equal(unmappedRes.coordinates.available, false);
    assert.equal(unmappedRes.coordinates.coordinates, null);
    assert.equal(unmappedRes.coordinates.provenanceState, 'unavailable');
    assert.equal(unmappedRes.coordinates.label, 'Location coordinates unavailable');

    const verifiedCoords = getPropertyDemoEnrichment(verifiedCustomRentListing);
    assert.equal(verifiedCoords.coordinates.available, true);
    assert.equal(verifiedCoords.coordinates.isApproximateLocalityCenter, false);
    assert.equal(verifiedCoords.coordinates.provenanceState, 'verified');
    assert.deepEqual(verifiedCoords.coordinates.coordinates, [12.9361, 77.6282]);
    assert.equal(verifiedCoords.coordinates.label, 'Verified Property Coordinates');

    const historicalCoords = getPropertyDemoEnrichment(historicalCsvRecord);
    assert.equal(historicalCoords.coordinates.available, false);
    assert.equal(historicalCoords.coordinates.coordinates, null);
    assert.equal(historicalCoords.coordinates.label, 'Location coordinates unavailable');
  });

  await t.test('3. Amenities are tailored by marketplace category and strip inappropriate residential/PG facilities', () => {
    const plotListing = fullCatalog.find((p) => p.id === 'DEMO-MKT-009')!;
    const plotEnrich = getPropertyDemoEnrichment(plotListing);
    assert.equal(plotEnrich.amenities.available, true);
    assert.equal(plotEnrich.amenities.isIllustrativeDemo, true);
    assert.equal(
      plotEnrich.amenities.label,
      'Illustrative Demo Amenities — confirmation required'
    );
    assert.ok(plotEnrich.amenities.amenities.includes('Paved Internal Roads'));
    assert.ok(
      !plotEnrich.amenities.amenities.some((a) =>
        ['Swimming Pool', 'Club House & Park', 'Elevator', 'Gym Access'].includes(a)
      ),
      'Plots & Land must not show residential club/pool/elevator amenities'
    );

    const industrialListing = fullCatalog.find((p) => p.id === 'DEMO-MKT-011')!;
    const indEnrich = getPropertyDemoEnrichment(industrialListing);
    assert.equal(
      indEnrich.amenities.label,
      'Illustrative Demo Amenities — confirmation required'
    );
    assert.ok(indEnrich.amenities.amenities.includes('3-Phase Industrial Power'));
    assert.ok(indEnrich.amenities.amenities.includes('Dedicated Loading Dock'));

    const shopListing = fullCatalog.find((p) => p.id === 'DEMO-MKT-008')!;
    const shopEnrich = getPropertyDemoEnrichment(shopListing);
    assert.ok(shopEnrich.amenities.amenities.includes('Street-Facing Display Frontage'));

    const verifiedAmenities = getPropertyDemoEnrichment(verifiedCustomRentListing);
    assert.equal(verifiedAmenities.amenities.provenanceState, 'verified');
    assert.equal(verifiedAmenities.amenities.label, 'Verified Amenities');
    assert.deepEqual(verifiedAmenities.amenities.amenities, verifiedCustomRentListing.amenities);

    const historicalAmenities = getPropertyDemoEnrichment(historicalCsvRecord);
    assert.equal(historicalAmenities.amenities.available, false);
    assert.deepEqual(historicalAmenities.amenities.amenities, []);
    assert.equal(historicalAmenities.amenities.label, 'Amenities unavailable');
  });

  await t.test('4. Security deposit enforces configurable rent multipliers, Buy Not applicable, and missing Not available', () => {
    const rentRes = fullCatalog.find((p) => p.id === 'DEMO-BLR-015')!;
    assert.equal(getDefaultDepositMultiplierMonths(rentRes), 3);

    const twoX = getPropertyDemoEnrichment(rentRes, { depositMultiplierMonths: 2 });
    assert.equal(twoX.deposit.status, 'illustrative_demo');
    assert.equal(twoX.deposit.isConfigurable, true);
    assert.equal(twoX.deposit.multiplierMonths, 2);
    assert.equal(twoX.deposit.amountInr, rentRes.rent * 2);
    assert.equal(
      twoX.deposit.label,
      'Illustrative Deposit Estimate — confirm with property provider'
    );

    const sixX = getPropertyDemoEnrichment(rentRes, { depositMultiplierMonths: 6 });
    assert.equal(sixX.deposit.multiplierMonths, 6);
    assert.equal(sixX.deposit.amountInr, rentRes.rent * 6);

    const buyProp = fullCatalog.find((p) => p.id === 'DEMO-MKT-001')!;
    const buyDeposit = getPropertyDemoEnrichment(buyProp);
    assert.equal(buyDeposit.deposit.status, 'not_applicable');
    assert.equal(buyDeposit.deposit.amountInr, null);
    assert.equal(buyDeposit.deposit.displayValue, 'Not applicable');
    assert.equal(buyDeposit.deposit.label, 'Not applicable');

    const zeroRentDemo: Property = {
      ...rentRes,
      rent: 0,
      deposit: 0,
    };
    const missingRentDeposit = getPropertyDemoEnrichment(zeroRentDemo);
    assert.equal(missingRentDeposit.deposit.status, 'not_available');
    assert.equal(missingRentDeposit.deposit.amountInr, null);
    assert.equal(missingRentDeposit.deposit.displayValue, 'Not available');

    const historicalDeposit = getPropertyDemoEnrichment(historicalCsvRecord);
    assert.equal(historicalDeposit.deposit.status, 'not_available');
    assert.equal(historicalDeposit.deposit.displayValue, 'Not available');

    const verifiedDeposit = getPropertyDemoEnrichment(verifiedCustomRentListing);
    assert.equal(verifiedDeposit.deposit.status, 'original_or_verified');
    assert.equal(verifiedDeposit.deposit.amountInr, 120000);
    assert.equal(verifiedDeposit.deposit.isConfigurable, false);
    assert.equal(verifiedDeposit.deposit.label, 'Verified Security Deposit');
  });

  await t.test('5. Representative photographs resolve local assets cleanly with fallback and preserve real/historical rules', () => {
    const plotImg = getPropertyDemoEnrichment(
      fullCatalog.find((p) => p.id === 'DEMO-MKT-009')!
    ).image;
    assert.equal(plotImg.imageUrl, '/images/bengaluru_plotted_land.jpg');
    assert.equal(plotImg.isIllustrative, true);
    assert.equal(
      plotImg.label,
      'Illustrative Property Image — not an actual listing photograph'
    );
    assert.equal(
      fs.existsSync(path.join(PUBLIC_IMAGES_DIR, 'bengaluru_plotted_land.jpg')),
      true
    );

    const industrialImg = getPropertyDemoEnrichment(
      fullCatalog.find((p) => p.id === 'DEMO-MKT-011')!
    ).image;
    assert.equal(industrialImg.imageUrl, '/images/bengaluru_industrial_warehouse.jpg');
    assert.equal(
      fs.existsSync(path.join(PUBLIC_IMAGES_DIR, 'bengaluru_industrial_warehouse.jpg')),
      true
    );

    const retailImg = getPropertyDemoEnrichment(
      fullCatalog.find((p) => p.id === 'DEMO-MKT-008')!
    ).image;
    assert.equal(retailImg.imageUrl, '/images/bengaluru_retail_shopfront.jpg');
    assert.equal(
      fs.existsSync(path.join(PUBLIC_IMAGES_DIR, 'bengaluru_retail_shopfront.jpg')),
      true
    );

    const verifiedImg = getPropertyDemoEnrichment(verifiedCustomRentListing).image;
    assert.equal(verifiedImg.isIllustrative, false);
    assert.equal(verifiedImg.provenanceState, 'verified');
    assert.equal(verifiedImg.label, 'Verified Listing Photograph');

    const historicalImg = getPropertyDemoEnrichment(historicalCsvRecord).image;
    assert.equal(historicalImg.available, false);
    assert.equal(historicalImg.imageUrl, DEFAULT_FALLBACK_IMAGE);
    assert.equal(
      historicalImg.label,
      'Property photograph unavailable (Historical 2022 CSV)'
    );
  });

  await t.test('6. All 5 provenance states render cleanly across UI views without modifying original source records', async () => {
    assert.deepEqual(Object.keys(PROVENANCE_STATE_META), [
      'original_source',
      'verified',
      'illustrative_demo',
      'historical',
      'unavailable',
    ]);

    // Verify original data preservation invariants
    assert.equal(sampleCore.length, 49);
    assert.equal(marketplaceExpansion.length, 12);
    assert.equal(fullCatalog.length, 61);
    assert.equal(processBengaluruDataset({ writeCleanedCsv: false }).cleanedRows.length, 879);
    const marketSummary = await getCurrentMarketSummary();
    assert.equal(marketSummary.validationStats.validSnapshotRows, 491);

    const legendHtml = renderToStaticMarkup(React.createElement(ProvenanceLegend, {}));
    for (const key of Object.keys(PROVENANCE_STATE_META) as Array<keyof typeof PROVENANCE_STATE_META>) {
      assert.ok(
        legendHtml.includes(PROVENANCE_STATE_META[key].shortLabel),
        `Expected legend to include ${PROVENANCE_STATE_META[key].shortLabel}`
      );
    }

    const demoRentCard = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: fullCatalog.find((p) => p.id === 'DEMO-BLR-015')!,
        onSelect: () => {},
        isCompared: false,
        onToggleCompare: () => {},
      })
    );
    assert.ok(demoRentCard.includes('Illustrative Property Image'));
    assert.ok(demoRentCard.includes('Illustrative Demo Score'));
    assert.ok(demoRentCard.includes('Illustrative Deposit Estimate'));
    assert.ok(demoRentCard.includes('Approximate locality location'));

    const historicalCard = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: historicalCsvRecord,
        onSelect: () => {},
        isCompared: false,
        onToggleCompare: () => {},
      })
    );
    assert.ok(historicalCard.includes('Not available'));
    assert.ok(historicalCard.includes('Location coordinates unavailable'));
    assert.ok(historicalCard.includes('Unknown'));

    const buyPlotCard = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: fullCatalog.find((p) => p.id === 'DEMO-MKT-009')!,
        onSelect: () => {},
        isCompared: false,
        onToggleCompare: () => {},
      })
    );
    assert.ok(buyPlotCard.includes('Not applicable'));
    assert.ok(buyPlotCard.includes('Paved Internal Roads'));

    const samplePrefs: RecommendationPreferences = {
      userType: 'Working Professional',
      preferredCategory: 'Residential',
      targetLocality: 'Koramangala',
      minBudget: 15000,
      maxBudget: 60000,
      maxDistanceKm: 5,
      requiredAmenities: ['Power Backup'],
      requiresMetro: false,
      minCommunityScore: 60,
      preferredBhk: '2 BHK',
      preferredFurnishing: 'Any',
      weights: { ...DEFAULT_MCDA_WEIGHTS },
    };

    const searchHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: fullCatalog,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(searchHtml.includes('Illustrative Demo Enrichment'));

    const recHtml = renderToStaticMarkup(
      React.createElement(RecommendationPage, {
        properties: fullCatalog,
        preferences: samplePrefs,
        onUpdatePreferences: () => {},
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(recHtml.includes('Illustrative Demo Enrichment'));

    const compareHtml = renderToStaticMarkup(
      React.createElement(ComparePage, {
        properties: fullCatalog,
        compareIds: ['DEMO-BLR-015', 'DEMO-MKT-009'],
        onRemoveFromCompare: () => {},
        onClearCompare: () => {},
        onAddToCompare: () => {},
        preferences: samplePrefs,
        onSelectProperty: () => {},
      })
    );
    assert.ok(compareHtml.includes('Price &amp; Security Deposit'));
    assert.ok(compareHtml.includes('Not applicable'));
    assert.ok(compareHtml.includes('Illustrative Deposit Estimate'));

    const hadWindow = 'window' in globalThis;
    const hadDocument = 'document' in globalThis;
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    if (!hadWindow) {
      (globalThis as any).window = {
        devicePixelRatio: 1,
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
      };
    }
    if (!hadDocument) {
      (globalThis as any).document = {
        documentElement: { style: {} },
        createElement: () => ({
          style: {},
          append: () => {},
          addEventListener: () => {},
          setAttribute: () => {},
        }),
      };
    }
    try {
      const { MapPage } = await import('../../pages/MapPage.tsx');
      const mapHtml = renderToStaticMarkup(
        React.createElement(MapPage, {
          properties: [...fullCatalog, historicalCsvRecord],
          onSelectProperty: () => {},
          selectedProperty: fullCatalog.find((p) => p.id === 'DEMO-BLR-015')!,
        })
      );
      assert.ok(mapHtml.includes('coords unavailable'));
      assert.ok(mapHtml.includes('Approximate locality location'));

      const mapUnavailableHtml = renderToStaticMarkup(
        React.createElement(MapPage, {
          properties: [...fullCatalog, historicalCsvRecord],
          onSelectProperty: () => {},
          selectedProperty: historicalCsvRecord,
        })
      );
      assert.ok(mapUnavailableHtml.includes('Location coordinates unavailable'));
    } finally {
      if (!hadWindow) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = prevWindow;
      }
      if (!hadDocument) {
        delete (globalThis as any).document;
      } else {
        (globalThis as any).document = prevDocument;
      }
    }

    const intelHtml = renderToStaticMarkup(
      React.createElement(PropertyIntelligencePage, {
        properties: fullCatalog,
        selectedProperty: fullCatalog.find((p) => p.id === 'DEMO-BLR-015')!,
        onSelectProperty: () => {},
      })
    );
    assert.ok(intelHtml.includes('Selected Property Enrichment &amp; Deposit Context'));
    assert.ok(intelHtml.includes('Illustrative Deposit Estimate'));
  });
});
