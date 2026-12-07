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
  amenityMatchesTerm,
  arePropertyAmenitiesUnknown,
  filterPropertiesForSearch,
  getAvailableAmenityOptions,
  normalizeAmenitiesList,
  normalizeAmenityName,
  normalizeLocalityName,
  normalizePropertyCategory,
  propertyMatchesLocality,
  propertyMatchesSubType,
} from '../../utils/amenities.ts';
import { DEFAULT_MCDA_WEIGHTS } from '../../utils/recommendationEngine.ts';
import { getPropertySourceInfo, isVerifiedProperty } from '../../utils/propertySource.ts';
import { mapBengaluruCsvRowToProperty } from '../bengaluruDataset.ts';
import { SearchPage } from '../../pages/SearchPage.tsx';
import { ComparePage } from '../../pages/ComparePage.tsx';
import { PropertyCard } from '../../components/common/PropertyCard.tsx';
import {
  dedupePropertiesById,
  fetchPublicPropertiesWithStatus,
  getStoredProperties,
  mergePropertyListsWithoutDuplicates,
} from '../../utils/storage.ts';
import { setGenuineStoreClientOverride } from '../genuinePropertyStore.ts';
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

const FULL_CATALOG: Property[] = [
  ...PUBLIC_PROPS,
  ...ILLUSTRATIVE_DEMO_PROPERTIES,
  ...COMPARATIVE_SAMPLE_PROPERTIES,
];

test('Comparative Search & Multi-Property Comparison Suite (Residential, PG, Commercial, Area/Rent Ranges & API)', async (t) => {
  await t.test('Comparative sample records DEMO-BLR-011..038 stay explicitly labeled as Sample Dataset and never Verified', () => {
    assert.equal(COMPARATIVE_SAMPLE_PROPERTIES.length, 28);
    assert.equal(FULL_CATALOG.length, 49);
    for (const demo of COMPARATIVE_SAMPLE_PROPERTIES) {
      assert.ok(demo.id.startsWith('DEMO-BLR-'));
      assert.equal(demo.isSample, true);
      assert.equal(demo.dataSourceType, 'sample');
      assert.equal(demo.approvalStatus, 'approved');
      assert.equal(demo.isPublished, true);
      assert.equal(isVerifiedProperty(demo), false);
      assert.equal(getPropertySourceInfo(demo).sourceCategory, 'sample_dataset');
    }
  });

  await t.test('Multiple matching Residential results return >= 2 properties across key localities and configurations', () => {
    for (const loc of ['Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Electronic City']) {
      const res = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Residential',
        selectedLocality: loc,
      });
      assert.ok(
        res.matchedProperties.length >= 2,
        `Expected >= 2 Residential matches in ${loc}, got ${res.matchedProperties.length}`
      );
      assert.ok(res.matchedProperties.every((p) => p.category === 'Residential'));
    }

    const oneBhkFurnished = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      preferredBhk: '1 BHK',
      preferredFurnishing: 'Furnished',
    });
    assert.ok(oneBhkFurnished.matchedProperties.length >= 2);
    assert.ok(oneBhkFurnished.matchedProperties.some((p) => p.id === 'DEMO-BLR-002'));
    assert.ok(oneBhkFurnished.matchedProperties.some((p) => p.id === 'DEMO-BLR-019'));

    const unfurnishedRes = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      preferredFurnishing: 'Unfurnished',
    });
    assert.ok(unfurnishedRes.matchedProperties.length >= 2);
  });

  await t.test('Multiple matching Student PG results return >= 2 and ignore Residential BHK rules', () => {
    for (const loc of ['Koramangala', 'HSR Layout', 'Electronic City', 'Malleshwaram']) {
      const pg = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Student PG',
        selectedLocality: loc,
        preferredBhk: '2 BHK', // Must be ignored for Student PG
      });
      assert.ok(
        pg.matchedProperties.length >= 2,
        `Expected >= 2 Student PG matches in ${loc}, got ${pg.matchedProperties.length}`
      );
      assert.ok(pg.matchedProperties.every((p) => p.category === 'Student PG'));
    }
  });

  await t.test('Multiple matching Commercial results return >= 2 across localities/subtypes and ignore Residential BHK rules', () => {
    for (const loc of ['Koramangala', 'HSR Layout', 'Indiranagar', 'Whitefield']) {
      const comm = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Commercial',
        selectedLocality: loc,
        preferredBhk: '3 BHK', // Must be ignored for Commercial
      });
      assert.ok(
        comm.matchedProperties.length >= 2,
        `Expected >= 2 Commercial matches in ${loc}, got ${comm.matchedProperties.length}`
      );
      assert.ok(comm.matchedProperties.every((p) => p.category === 'Commercial'));
    }

    for (const subType of ['Office', 'Shop / Retail', 'Coworking'] as const) {
      const subRes = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Commercial',
        propertySubType: subType,
      });
      assert.ok(
        subRes.matchedProperties.length >= 2,
        `Expected >= 2 Commercial matches for ${subType}, got ${subRes.matchedProperties.length}`
      );
    }

    // Retail shop on ground floor must NOT be misclassified as Office
    const officeOnly = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Commercial',
      propertySubType: 'Office',
    });
    assert.ok(
      !officeOnly.matchedProperties.some((p) => p.id === 'DEMO-BLR-023'),
      'Ground Floor Retail Shop must not match Office subtype'
    );
  });

  await t.test('Residential Apartment and Villa / Independent House coverage across Koramangala and key localities', () => {
    const koraApt = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedLocality: 'Koramangala',
      propertySubType: 'Apartment',
    });
    assert.ok(koraApt.matchedProperties.length >= 2);
    assert.ok(koraApt.matchedProperties.every((p) => propertyMatchesSubType(p, 'Apartment')));

    for (const villaSubType of ['House / Villa', 'Villa', 'Independent House'] as const) {
      const koraVilla = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Residential',
        selectedLocality: 'Koramangala',
        propertySubType: villaSubType,
      });
      assert.ok(
        koraVilla.matchedProperties.length >= 2,
        `Expected >= 2 Koramangala ${villaSubType} matches, got ${koraVilla.matchedProperties.length}`
      );
      assert.ok(
        koraVilla.matchedProperties.every((p) => propertyMatchesSubType(p, 'House / Villa'))
      );
      assert.ok(
        !koraVilla.matchedProperties.some((p) => propertyMatchesSubType(p, 'Apartment'))
      );
    }

    for (const loc of ['Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Jayanagar']) {
      const locVilla = filterPropertiesForSearch(FULL_CATALOG, {
        selectedCategory: 'Residential',
        selectedLocality: loc,
        propertySubType: 'House / Villa',
      });
      assert.ok(
        locVilla.matchedProperties.length >= 2,
        `Expected >= 2 Villa / House matches in ${loc}, got ${locVilla.matchedProperties.length}`
      );
    }

    // Amenity & cross-category combinations requested in Task 4
    const resWifi = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedAmenities: ['High-Speed WiFi'],
      amenityMatchMode: 'all',
    });
    assert.ok(resWifi.matchedProperties.length >= 15);

    const resWifiParking = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedAmenities: ['High-Speed WiFi', 'Covered Parking'],
      amenityMatchMode: 'all',
    });
    assert.ok(resWifiParking.matchedProperties.length >= 15);

    const pgWifi = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Student PG',
      selectedAmenities: ['High-Speed WiFi'],
      amenityMatchMode: 'all',
    });
    assert.ok(pgWifi.matchedProperties.length >= 10);

    const pgMeals = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Student PG',
      selectedAmenities: ['Food / 3 Meals Included'],
      amenityMatchMode: 'all',
    });
    assert.ok(pgMeals.matchedProperties.length >= 10);

    const commAc = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Commercial',
      selectedAmenities: ['Air Conditioning'],
      amenityMatchMode: 'all',
    });
    assert.ok(commAc.matchedProperties.length >= 12);

    const commConf = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Commercial',
      selectedAmenities: ['Conference Rooms'],
      amenityMatchMode: 'all',
    });
    assert.ok(commConf.matchedProperties.length >= 10);
  });

  await t.test('Area range filtering and sorting exclude out-of-range and unknown-area properties', () => {
    const unknownAreaProp: Property = {
      ...FULL_CATALOG[0],
      id: 'TEST-UNKNOWN-AREA',
      specs: { ...FULL_CATALOG[0].specs, areaSqFt: 0 },
    };

    const res = filterPropertiesForSearch([...FULL_CATALOG, unknownAreaProp], {
      minAreaSqFt: 1000,
      maxAreaSqFt: 1500,
      sortBy: 'area-asc',
    });

    assert.ok(res.matchedProperties.length >= 4);
    assert.ok(!res.matchedProperties.some((p) => p.id === 'TEST-UNKNOWN-AREA'));
    for (let i = 0; i < res.matchedProperties.length; i += 1) {
      const area = res.matchedProperties[i].specs.areaSqFt;
      assert.ok(area >= 1000 && area <= 1500);
      if (i > 0) {
        assert.ok(area >= res.matchedProperties[i - 1].specs.areaSqFt);
      }
    }

    const resDesc = filterPropertiesForSearch(FULL_CATALOG, {
      minAreaSqFt: 1500,
      sortBy: 'area-desc',
    });
    assert.ok(resDesc.matchedProperties.length >= 4);
    for (let i = 1; i < resDesc.matchedProperties.length; i += 1) {
      assert.ok(
        resDesc.matchedProperties[i].specs.areaSqFt <=
          resDesc.matchedProperties[i - 1].specs.areaSqFt
      );
    }
  });

  await t.test('Rent range filtering accurately bounds min and max monthly rent', () => {
    const midResidential = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      minBudget: 25000,
      maxBudget: 40000,
      sortBy: 'rent-asc',
    });
    assert.ok(midResidential.matchedProperties.length >= 4);
    assert.ok(
      midResidential.matchedProperties.every((p) => p.rent >= 25000 && p.rent <= 40000)
    );

    const pgRange = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Student PG',
      minBudget: 9000,
      maxBudget: 13500,
    });
    assert.ok(pgRange.matchedProperties.length >= 5);
    assert.ok(pgRange.matchedProperties.every((p) => p.rent >= 9000 && p.rent <= 13500));
  });

  await t.test('Amenity Match Any vs Match All distinguishes partial overlap from full conjunction', () => {
    const selected = ['Gym Access', 'Swimming Pool', 'High-Speed WiFi'];
    const matchAll = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedAmenities: selected,
      amenityMatchMode: 'all',
    });
    const matchAny = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedAmenities: selected,
      amenityMatchMode: 'any',
    });

    assert.ok(matchAll.matchedProperties.length >= 3);
    assert.ok(matchAny.matchedProperties.length > matchAll.matchedProperties.length);
    for (const p of matchAll.matchedProperties) {
      for (const reqAmenity of selected) {
        assert.ok(p.amenities.some((a) => amenityMatchesTerm(a, reqAmenity)));
      }
    }
    for (const p of matchAny.matchedProperties) {
      assert.ok(
        selected.some((reqAmenity) =>
          p.amenities.some((a) => amenityMatchesTerm(a, reqAmenity))
        )
      );
    }
  });

  await t.test('PropertyCard and ComparePage display multiple selected properties side-by-side with rent, area, furnishing, config & suitability', () => {
    const comparePair = [
      FULL_CATALOG.find((p) => p.id === 'DEMO-BLR-015')!,
      FULL_CATALOG.find((p) => p.id === 'DEMO-BLR-016')!,
    ];
    assert.equal(comparePair.length, 2);

    const cardHtml = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: comparePair[0],
        onSelect: () => {},
        isCompared: true,
        onToggleCompare: () => {},
        suitabilityScore: 88.4,
      })
    );
    assert.ok(cardHtml.includes('1,220 sq.ft'));
    assert.ok(cardHtml.includes('Fully Furnished'));
    assert.ok(cardHtml.includes('Koramangala'));
    assert.ok(cardHtml.includes('88.4'));

    const compareHtml = renderToStaticMarkup(
      React.createElement(ComparePage, {
        properties: FULL_CATALOG,
        compareIds: comparePair.map((p) => p.id),
        onRemoveFromCompare: () => {},
        onClearCompare: () => {},
        onAddToCompare: () => {},
        preferences: {
          userType: 'Working Professional',
          preferredCategory: 'Residential',
          targetLocality: 'Koramangala',
          minBudget: 15000,
          maxBudget: 45000,
          maxDistanceKm: 3.0,
          requiredAmenities: ['Power Backup', 'Covered Parking'],
          requiresMetro: false,
          minCommunityScore: 75,
          preferredBhk: '2 BHK',
          preferredFurnishing: 'Any',
          weights: { ...DEFAULT_MCDA_WEIGHTS },
        },
        onSelectProperty: () => {},
      })
    );
    assert.ok(compareHtml.includes('Koramangala Canopy Court 2BHK (Demo)'));
    assert.ok(compareHtml.includes('1st Block Maple Corner 2BHK (Demo)'));
    assert.ok(compareHtml.includes('1220 sq.ft'));
    assert.ok(compareHtml.includes('1100 sq.ft'));
    assert.ok(compareHtml.includes('MCDA Suitability Score'));
  });

  await t.test('Empty and single-result searches honestly report exact counts without padding unrelated listings', () => {
    // Empty (0 results) with area restricting diagnostic
    const emptyRes = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Student PG',
      minAreaSqFt: 3000,
    });
    assert.equal(emptyRes.matchedProperties.length, 0);
    const areaFactor = emptyRes.restrictingFactors.find((f) => f.key === 'area');
    assert.ok(areaFactor);
    assert.ok(areaFactor.matchesWithoutFilter >= 7);

    // Single-result (1 match): Rajajinagar Residential only has PROP-BLR-005
    const singleFiltered = filterPropertiesForSearch(FULL_CATALOG, {
      selectedCategory: 'Residential',
      selectedLocality: 'Rajajinagar',
    });
    assert.equal(singleFiltered.matchedProperties.length, 1);

    const singleSearchUiHtml = renderToStaticMarkup(
      React.createElement(SearchPage, {
        properties: singleFiltered.matchedProperties,
        onSelectProperty: () => {},
        compareIds: [],
        onToggleCompare: () => {},
      })
    );
    assert.ok(singleSearchUiHtml.includes('Only'));
    assert.ok(singleSearchUiHtml.includes('1 matching property'));
    assert.ok(singleSearchUiHtml.includes('Brigade Gateway Elegance 2BHK'));
  });

  await t.test('GET /api/properties supports full results, multi-filter queries, area/rent ranges, and optional pagination', async () => {
    process.env.CREDS_DISABLE_AUTOSTART = 'true';
    const { createApp } = await import('../../../server.ts');
    const app = await createApp({ skipFrontendMiddleware: true });
    const httpServer = app.listen(0, '127.0.0.1');

    try {
      await new Promise<void>((resolve) => httpServer.once('listening', resolve));
      const addr = httpServer.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to bind ephemeral port for API search test');
      }
      const apiBase = `http://127.0.0.1:${addr.port}`;

      // 1. Unfiltered returns full catalog (>= 36 sample records)
      const allRes = await fetch(`${apiBase}/api/properties`);
      assert.equal(allRes.status, 200);
      const allJson = (await allRes.json()) as { properties: Property[]; totalCount: number };
      assert.ok(allJson.totalCount >= 36);
      assert.equal(allJson.properties.length, allJson.totalCount);

      // 2. Category + locality returns multiple matches (Koramangala Residential >= 2)
      const koraRes = await fetch(
        `${apiBase}/api/properties?category=Residential&locality=Koramangala`
      );
      assert.equal(koraRes.status, 200);
      const koraJson = (await koraRes.json()) as { properties: Property[]; totalCount: number };
      assert.ok(koraJson.properties.length >= 2);
      assert.ok(
        koraJson.properties.every(
          (p) => p.category === 'Residential' && p.locality === 'Koramangala'
        )
      );

      // 3. Area range & sorting
      const areaRes = await fetch(
        `${apiBase}/api/properties?minArea=1000&maxArea=1500&sortBy=area-asc`
      );
      assert.equal(areaRes.status, 200);
      const areaJson = (await areaRes.json()) as { properties: Property[] };
      assert.ok(areaJson.properties.length >= 4);
      for (let i = 0; i < areaJson.properties.length; i += 1) {
        const sqFt = areaJson.properties[i].specs.areaSqFt;
        assert.ok(sqFt >= 1000 && sqFt <= 1500);
        if (i > 0) assert.ok(sqFt >= areaJson.properties[i - 1].specs.areaSqFt);
      }

      // 4. Student PG ignores BHK filter parameter cleanly
      const pgBhkRes = await fetch(
        `${apiBase}/api/properties?category=Student%20PG&bhk=2%20BHK`
      );
      assert.equal(pgBhkRes.status, 200);
      const pgBhkJson = (await pgBhkRes.json()) as { properties: Property[] };
      assert.ok(pgBhkJson.properties.length >= 7);

      // 5. Optional pagination slices cleanly without losing totalCount
      const page1Res = await fetch(`${apiBase}/api/properties?page=1&limit=10`);
      const page1Json = (await page1Res.json()) as {
        properties: Property[];
        totalCount: number;
        page: number;
        totalPages: number;
      };
      assert.equal(page1Json.properties.length, 10);
      assert.equal(page1Json.page, 1);
      assert.ok(page1Json.totalCount >= 36);
      assert.ok(page1Json.totalPages >= 4);

      // 6. Category + locality checks for Student PG (Koramangala) and Commercial (HSR Layout)
      const pgKoraRes = await fetch(
        `${apiBase}/api/properties?category=Student%20PG&locality=Koramangala`
      );
      assert.equal(pgKoraRes.status, 200);
      const pgKoraJson = (await pgKoraRes.json()) as { properties: Property[]; totalCount: number };
      assert.ok(pgKoraJson.totalCount >= 2);
      assert.ok(
        pgKoraJson.properties.every(
          (p) => p.category === 'Student PG' && p.locality === 'Koramangala'
        )
      );

      const commHsrRes = await fetch(
        `${apiBase}/api/properties?category=Commercial&locality=HSR%20Layout`
      );
      assert.equal(commHsrRes.status, 200);
      const commHsrJson = (await commHsrRes.json()) as { properties: Property[]; totalCount: number };
      assert.ok(commHsrJson.totalCount >= 2);
      assert.ok(
        commHsrJson.properties.every(
          (p) => p.category === 'Commercial' && p.locality === 'HSR Layout'
        )
      );

      // 7. Genuine-properties query failure does NOT fail GET /api/properties
      setGenuineStoreClientOverride({
        mode: 'mock-supabase',
        configured: true,
        tableReady: false,
        tableProbeReason: 'Simulated genuine_properties table failure',
      });
      try {
        const isolatedRes = await fetch(`${apiBase}/api/properties`);
        assert.equal(isolatedRes.status, 200);
        const isolatedJson = (await isolatedRes.json()) as {
          properties: Property[];
          totalCount: number;
        };
        assert.ok(isolatedJson.totalCount >= 36);
        assert.equal(isolatedJson.properties.length, isolatedJson.totalCount);
        assert.ok(
          !isolatedJson.properties.some((p) => String(p.id).startsWith('GEN-BLR-')),
          'Expected empty genuine-properties contribution when genuine_properties fails'
        );
      } finally {
        setGenuineStoreClientOverride(null);
      }
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      if (typeof app.locals.closeSessionStore === 'function') {
        await app.locals.closeSessionStore();
      }
    }
  });

  await t.test('fetchPublicPropertiesWithStatus preserves local fallback without duplicates on empty API or errors', async () => {
    const fallbackCatalog = getStoredProperties();
    assert.equal(fallbackCatalog.length, 49);

    // 1. Unexpected empty API array preserves local fallback and reports warning
    const emptyApiResult = await fetchPublicPropertiesWithStatus({
      fetcher: (async () =>
        new Response(JSON.stringify({ properties: [], totalCount: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
      fallbackProperties: fallbackCatalog,
    });
    assert.equal(emptyApiResult.source, 'local-fallback');
    assert.equal(emptyApiResult.emptyBackendCatalog, true);
    assert.equal(emptyApiResult.properties.length, 49);
    assert.ok(emptyApiResult.warning && emptyApiResult.warning.includes('0 published properties'));

    // 2. HTTP 503 error falls back cleanly without losing sample data
    const errorApiResult = await fetchPublicPropertiesWithStatus({
      fetcher: (async () =>
        new Response(JSON.stringify({ error: 'Database unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
      fallbackProperties: fallbackCatalog,
    });
    assert.equal(errorApiResult.source, 'local-fallback');
    assert.equal(errorApiResult.emptyBackendCatalog, false);
    assert.equal(errorApiResult.properties.length, 49);
    assert.ok(errorApiResult.warning && errorApiResult.warning.includes('Database unavailable'));

    // 3. Merging and deduplicating avoids duplicate property IDs
    const duplicated = [...fallbackCatalog, ...fallbackCatalog.slice(0, 5)];
    assert.equal(dedupePropertiesById(duplicated).length, 49);
    assert.equal(
      mergePropertyListsWithoutDuplicates(fallbackCatalog.slice(0, 10), fallbackCatalog).length,
      49
    );
  });
});
