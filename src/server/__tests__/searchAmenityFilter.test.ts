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
import {
  amenityMatchesTerm,
  arePropertyAmenitiesUnknown,
  filterPropertiesForSearch,
  getAvailableAmenityOptions,
  normalizeAmenitiesList,
  normalizeAmenityName,
  normalizeLocalityName,
  normalizePropertyCategory,
  propertyMatchesLocality,
} from '../../utils/amenities.ts';
import { getPropertySourceInfo, isVerifiedProperty } from '../../utils/propertySource.ts';
import { mapBengaluruCsvRowToProperty } from '../bengaluruDataset.ts';
import { SearchPage } from '../../pages/SearchPage.tsx';
import type { Property } from '../../types/property.ts';

const PUBLIC_PROPS = INITIAL_PROPERTIES.filter(
  (p) => p.isPublished === true && p.approvalStatus === 'approved'
);
const COMBINED_PUBLIC_CATALOG = [...PUBLIC_PROPS, ...ILLUSTRATIVE_DEMO_PROPERTIES];

const USER_SELECTED_COMMERCIAL_AMENITIES = [
  'High-Speed WiFi',
  'Power Backup',
  'Air Conditioning',
  '24/7 Security & CCTV',
  'Covered Parking',
  'Gym Access',
];

test('Commercial Property Search, Amenity Modes (Match All / Match Any), Aliases & Unknown Data', async (t) => {
  await t.test('Commercial category includes all 4 published Commercial properties and normalizes category variants', () => {
    const resExact = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'Commercial',
    });
    assert.deepEqual(
      resExact.matchedProperties.map((p) => p.id),
      ['PROP-BLR-010', 'PROP-BLR-011', 'PROP-BLR-012', 'PROP-BLR-013']
    );

    const resLower = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'commercial',
    });
    assert.equal(resLower.matchedProperties.length, 4);

    assert.equal(normalizePropertyCategory('commercial'), 'Commercial');
    assert.equal(normalizePropertyCategory('Office'), 'Commercial');
    assert.equal(normalizePropertyCategory('student pg'), 'Student PG');
    assert.equal(normalizePropertyCategory('residential'), 'Residential');
  });

  await t.test('Match All with the 6 selected amenities returns 0 Commercial properties and identifies missing amenities accurately', () => {
    const res = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'Commercial',
      selectedAmenities: USER_SELECTED_COMMERCIAL_AMENITIES,
      amenityMatchMode: 'all',
    });

    assert.equal(res.matchedProperties.length, 0);
    assert.equal(res.baseMatchingProperties.length, 4);
    assert.equal(res.determinableAmenityCount, 4);
    assert.equal(res.unknownAmenityCount, 0);

    const gymDiag = res.missingAmenityDiagnostics.find((d) => d.amenity === 'Gym Access');
    assert.ok(gymDiag, 'Gym Access should be reported missing');
    assert.equal(gymDiag.missingFromCount, 4);
    assert.equal(gymDiag.totalEvaluatedCount, 4);
    assert.equal(gymDiag.missingFromAll, true);

    const parkingDiag = res.missingAmenityDiagnostics.find((d) => d.amenity === 'Covered Parking');
    assert.ok(parkingDiag, 'Covered Parking should be reported missing from 1 property (PROP-BLR-010)');
    assert.equal(parkingDiag.missingFromCount, 1);
    assert.equal(parkingDiag.totalEvaluatedCount, 4);
    assert.equal(parkingDiag.missingFromAll, false);
  });

  await t.test('Removing Gym Access under Match All returns the 3 Commercial properties with Covered Parking', () => {
    const withoutGym = USER_SELECTED_COMMERCIAL_AMENITIES.filter((a) => a !== 'Gym Access');
    const res = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'Commercial',
      selectedAmenities: withoutGym,
      amenityMatchMode: 'all',
    });

    assert.deepEqual(
      res.matchedProperties.map((p) => p.id),
      ['PROP-BLR-011', 'PROP-BLR-012', 'PROP-BLR-013']
    );
  });

  await t.test('Match Any (OR) with all 6 selected amenities returns all 4 Commercial properties', () => {
    const res = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'Commercial',
      selectedAmenities: USER_SELECTED_COMMERCIAL_AMENITIES,
      amenityMatchMode: 'any',
    });

    assert.deepEqual(
      res.matchedProperties.map((p) => p.id),
      ['PROP-BLR-010', 'PROP-BLR-011', 'PROP-BLR-012', 'PROP-BLR-013']
    );
  });

  await t.test('Amenity normalization and aliases match equivalent names across forms, DB values, and search', () => {
    assert.equal(normalizeAmenityName('wi-fi'), 'High-Speed WiFi');
    assert.equal(normalizeAmenityName('AC'), 'Air Conditioning');
    assert.equal(normalizeAmenityName('Lift'), 'Elevator');
    assert.equal(normalizeAmenityName('CCTV'), '24/7 Security & CCTV');
    assert.equal(normalizeAmenityName('Car Parking'), 'Covered Parking');
    assert.equal(normalizeAmenityName('Fitness Center'), 'Gym Access');
    assert.equal(normalizeAmenityName('Meeting Room'), 'Conference Rooms');
    assert.equal(normalizeAmenityName('DG Backup'), 'Power Backup');

    // Deduplication on normalization
    assert.deepEqual(
      normalizeAmenitiesList(['wi-fi', 'High-Speed WiFi', 'Central AC', 'Lift']),
      ['High-Speed WiFi', 'Air Conditioning', 'Elevator']
    );

    // Token-boundary safety: AC must not match space/facilities; Two-Wheeler Parking must not match Covered Parking
    assert.equal(amenityMatchesTerm('Shared Workspace', 'Air Conditioning'), false);
    assert.equal(amenityMatchesTerm('Two-Wheeler Parking', 'Covered Parking'), false);
    assert.equal(amenityMatchesTerm('24x7 CCTV Surveillance', '24/7 Security & CCTV'), true);
    assert.equal(amenityMatchesTerm('Basement Car Parking', 'Covered Parking'), true);

    // Search using alias inputs matches Commercial properties stored with canonical names
    const aliasSearch = filterPropertiesForSearch(PUBLIC_PROPS, {
      selectedCategory: 'Commercial',
      selectedAmenities: ['Wi-Fi', 'Central AC', 'CCTV', 'Lift', 'Basement Parking'],
      amenityMatchMode: 'all',
    });
    assert.deepEqual(
      aliasSearch.matchedProperties.map((p) => p.id),
      ['PROP-BLR-011', 'PROP-BLR-012', 'PROP-BLR-013']
    );
  });

  await t.test('Properties with unknown/unavailable amenity data are excluded from matches and missing-amenity attribution', () => {
    const historicalCsvProp = mapBengaluruCsvRowToProperty({
      postedOn: '2022-05-12',
      bhk: 2,
      rent: 24000,
      size: 1100,
      floor: '2 out of 4',
      areaType: 'Super Area',
      areaLocality: 'Koramangala 4th Block',
      city: 'Bangalore',
      furnishingStatus: 'Semi-Furnished',
      tenantPreferred: 'Bachelors/Family',
      bathroom: 2,
      pointOfContact: 'Contact Owner',
    });

    const explicitUnknownCommercial: Property = {
      ...PUBLIC_PROPS.find((p) => p.id === 'PROP-BLR-010')!,
      id: 'PROP-UNKNOWN-AMENITIES',
      name: 'Commercial Listing With Unknown Amenities',
      amenities: undefined as unknown as string[],
    };

    assert.equal(arePropertyAmenitiesUnknown(historicalCsvProp), true);
    assert.equal(arePropertyAmenitiesUnknown(explicitUnknownCommercial), true);

    const mixedPool: Property[] = [...PUBLIC_PROPS, explicitUnknownCommercial];
    const resAll = filterPropertiesForSearch(mixedPool, {
      selectedCategory: 'Commercial',
      selectedAmenities: USER_SELECTED_COMMERCIAL_AMENITIES,
      amenityMatchMode: 'all',
    });

    assert.equal(resAll.matchedProperties.length, 0);
    assert.equal(resAll.baseMatchingProperties.length, 5);
    assert.equal(resAll.determinableAmenityCount, 4);
    assert.equal(resAll.unknownAmenityCount, 1);

    // Missing diagnostics denominator must be 4 (determinable properties), NOT 5
    const gymDiag = resAll.missingAmenityDiagnostics.find((d) => d.amenity === 'Gym Access');
    assert.ok(gymDiag);
    assert.equal(gymDiag.totalEvaluatedCount, 4);
    assert.equal(gymDiag.missingFromCount, 4);

    // Even in Match Any, unknown-amenity listing does not falsely match
    const resAny = filterPropertiesForSearch(mixedPool, {
      selectedCategory: 'Commercial',
      selectedAmenities: ['High-Speed WiFi'],
      amenityMatchMode: 'any',
    });
    assert.equal(resAny.matchedProperties.length, 4);
    assert.ok(!resAny.matchedProperties.some((p) => p.id === 'PROP-UNKNOWN-AMENITIES'));
  });

  await t.test('SearchPage renders Match All / Match Any toggle, active mode explanation, full amenity options, and count', () => {
    const availableOptions = getAvailableAmenityOptions(PUBLIC_PROPS);
    assert.ok(availableOptions.includes('Conference Rooms'));
    assert.ok(availableOptions.includes('Coworking Lounge'));
    assert.ok(availableOptions.includes('Cafeteria & Pantry'));

    const html = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: PUBLIC_PROPS,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );

    assert.ok(html.includes('Match All'));
    assert.ok(html.includes('Match Any'));
    assert.ok(html.includes('Mode: Match All (AND)'));
    assert.ok(html.includes('11 matching'));
    assert.ok(html.includes('Conference Rooms'));
    assert.ok(html.includes('Coworking Lounge'));
    assert.ok(html.includes('All Property Types'));
    assert.ok(html.includes('Clear All'));
  });
});

test('Expanded Catalog: Single & Multi-Amenity Search, Residential/Commercial Coverage, Locality Tolerance, Combined Search & No-Results', async (t) => {
  await t.test('Illustrative DEMO-BLR-* records are strictly labelled as Sample Dataset and never Verified', () => {
    assert.equal(INITIAL_PROPERTIES.length, 13);
    assert.equal(ILLUSTRATIVE_DEMO_PROPERTIES.length, 10);
    for (const demo of ILLUSTRATIVE_DEMO_PROPERTIES) {
      assert.ok(demo.id.startsWith('DEMO-BLR-'));
      assert.equal(demo.isSample, true);
      assert.equal(demo.dataSourceType, 'sample');
      assert.equal(demo.approvalStatus, 'approved');
      assert.equal(demo.isPublished, true);
      assert.equal(isVerifiedProperty(demo), false);
      const info = getPropertySourceInfo(demo);
      assert.equal(info.sourceCategory, 'sample_dataset');
      assert.equal(info.isSample, true);
      assert.equal(info.isVerifiedListing, false);
    }
  });

  await t.test('1-3. Single amenity searches: Gym Access alone, Covered Parking alone, and Wi-Fi alone', () => {
    const gymRes = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedAmenities: ['Gym Access'],
      amenityMatchMode: 'all',
    });
    assert.ok(gymRes.matchedProperties.length >= 8);
    assert.ok(gymRes.matchedProperties.some((p) => p.category === 'Student PG'));
    assert.ok(gymRes.matchedProperties.some((p) => p.category === 'Residential'));
    assert.ok(gymRes.matchedProperties.some((p) => p.category === 'Commercial'));

    const parkingRes = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedAmenities: ['Covered Parking'],
      amenityMatchMode: 'all',
    });
    assert.ok(parkingRes.matchedProperties.length >= 10);
    assert.ok(!parkingRes.matchedProperties.some((p) => p.id === 'PROP-BLR-010'));

    const wifiRes = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedAmenities: ['Wi-Fi'],
      amenityMatchMode: 'all',
    });
    assert.ok(wifiRes.matchedProperties.length >= 18);
    assert.ok(wifiRes.matchedProperties.some((p) => p.id === 'DEMO-BLR-002'));
    assert.ok(!wifiRes.matchedProperties.some((p) => p.id === 'DEMO-BLR-003'));
  });

  await t.test('4-5. Multiple amenities with Match All and Match Any (including all 6 Commercial amenities)', () => {
    const commercialMatchAll = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
      selectedAmenities: USER_SELECTED_COMMERCIAL_AMENITIES,
      amenityMatchMode: 'all',
    });
    assert.deepEqual(
      commercialMatchAll.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-007']
    );

    const commercialMatchAny = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
      selectedAmenities: USER_SELECTED_COMMERCIAL_AMENITIES,
      amenityMatchMode: 'any',
    });
    assert.equal(commercialMatchAny.matchedProperties.length, 7);

    const residentialMultiAll = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Residential',
      selectedAmenities: ['High-Speed WiFi', 'Covered Parking', 'Gym Access'],
      amenityMatchMode: 'all',
    });
    assert.ok(residentialMultiAll.matchedProperties.length >= 4);
    assert.ok(
      residentialMultiAll.matchedProperties.every((p) => p.category === 'Residential')
    );
  });

  await t.test('6. Residential search covers Apartments, Houses/Villas, BHK, Furnishing, Rent, and Amenities without Commercial/PG mismatch', () => {
    const allRes = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Residential',
    });
    assert.equal(allRes.matchedProperties.length, 9);
    assert.ok(allRes.matchedProperties.every((p) => p.category === 'Residential'));

    const oneBhk = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Residential',
      preferredBhk: '1 BHK',
    });
    assert.deepEqual(
      oneBhk.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-002', 'DEMO-BLR-003']
    );

    const unfurnished = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Residential',
      preferredFurnishing: 'Unfurnished',
    });
    assert.deepEqual(
      unfurnished.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-003']
    );

    const houseVilla = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Residential',
      propertySubType: 'House / Villa',
    });
    assert.deepEqual(
      houseVilla.matchedProperties.map((p) => p.id),
      ['PROP-BLR-008', 'DEMO-BLR-004', 'DEMO-BLR-010']
    );

    const pgRes = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Student PG',
      selectedAmenities: ['Gym Access', 'Food / 3 Meals Included'],
      amenityMatchMode: 'all',
    });
    assert.deepEqual(
      pgRes.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-001', 'DEMO-BLR-009']
    );
  });

  await t.test('7. Commercial search covers Offices, Shops, Coworking, Rent, and Amenities without Residential/PG mismatch', () => {
    const allComm = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
    });
    assert.equal(allComm.matchedProperties.length, 7);
    assert.ok(allComm.matchedProperties.every((p) => p.category === 'Commercial'));

    const shopSearch = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
      propertySubType: 'Shop / Retail',
    });
    assert.deepEqual(
      shopSearch.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-006']
    );

    const coworkingSearch = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
      propertySubType: 'Coworking',
    });
    assert.ok(coworkingSearch.matchedProperties.some((p) => p.id === 'DEMO-BLR-008'));
    assert.ok(
      coworkingSearch.matchedProperties.every((p) => p.category === 'Commercial')
    );

    const budgetOffice = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedCategory: 'Commercial',
      propertySubType: 'Office',
      maxBudget: 150000,
    });
    assert.ok(budgetOffice.matchedProperties.some((p) => p.id === 'DEMO-BLR-007'));
    assert.ok(!budgetOffice.matchedProperties.some((p) => p.id === 'PROP-BLR-011'));
  });

  await t.test('8. Locality search covers key Bengaluru areas, spelling variations, and address text', () => {
    const keyLocalities = [
      'Whitefield',
      'Electronic City',
      'Marathahalli',
      'Indiranagar',
      'Jayanagar',
      'HSR Layout',
      'BTM Layout',
    ];
    for (const loc of keyLocalities) {
      const res = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
        selectedLocality: loc,
      });
      assert.ok(res.matchedProperties.length >= 1, `Expected >= 1 listing for ${loc}`);
    }

    assert.equal(normalizeLocalityName('Indira Nagar'), 'Indiranagar');
    assert.equal(normalizeLocalityName('marathalli'), 'Marathahalli');
    assert.equal(normalizeLocalityName('ecity'), 'Electronic City');
    assert.equal(normalizeLocalityName('hsr'), 'HSR Layout');
    assert.equal(normalizeLocalityName('malleswaram'), 'Malleshwaram');
    assert.equal(normalizeLocalityName('jaya nagar'), 'Jayanagar');

    const misspelledMarathahalli = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      searchQuery: 'marathalli',
    });
    assert.deepEqual(
      misspelledMarathahalli.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-002', 'DEMO-BLR-007']
    );

    const ecityQuery = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedLocality: 'ecity',
    });
    assert.deepEqual(
      ecityQuery.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-001', 'DEMO-BLR-005']
    );

    const addressSearch = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      searchQuery: '100 Feet Road',
    });
    assert.ok(addressSearch.matchedProperties.some((p) => p.id === 'DEMO-BLR-006'));
    assert.equal(
      propertyMatchesLocality(
        COMBINED_PUBLIC_CATALOG.find((p) => p.id === 'DEMO-BLR-001')!,
        'Neeladri'
      ),
      true
    );
  });

  await t.test('9. Combined locality + budget + amenity search returns accurate intersection', () => {
    const combined = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedLocality: 'Electronic City',
      maxBudget: 25000,
      selectedAmenities: ['Gym Access', 'Wi-Fi'],
      amenityMatchMode: 'all',
    });
    assert.deepEqual(
      combined.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-001', 'DEMO-BLR-005']
    );

    const combinedStrict = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedLocality: 'ecity',
      selectedCategory: 'Residential',
      maxBudget: 25000,
      selectedAmenities: ['Swimming Pool', 'Covered Parking', 'Gym Access'],
      amenityMatchMode: 'all',
    });
    assert.deepEqual(
      combinedStrict.matchedProperties.map((p) => p.id),
      ['DEMO-BLR-005']
    );
  });

  await t.test('10. No-results behaviour returns 0 results with restricting diagnostics and never leaks unrelated properties', () => {
    const unknownLocality = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedLocality: 'Yelahanka',
      selectedCategory: 'Residential',
    });
    assert.equal(unknownLocality.matchedProperties.length, 0);
    const locFactor = unknownLocality.restrictingFactors.find((f) => f.key === 'locality');
    assert.ok(locFactor, 'Expected Locality restricting factor diagnostic');
    assert.equal(locFactor.matchesWithoutFilter, 9);

    const impossibleBudget = filterPropertiesForSearch(COMBINED_PUBLIC_CATALOG, {
      selectedLocality: 'Indiranagar',
      selectedCategory: 'Commercial',
      maxBudget: 15000,
    });
    assert.equal(impossibleBudget.matchedProperties.length, 0);
    const budgetFactor = impossibleBudget.restrictingFactors.find((f) => f.key === 'budget');
    assert.ok(budgetFactor);
    assert.equal(budgetFactor.matchesWithoutFilter, 1);
  });
});
