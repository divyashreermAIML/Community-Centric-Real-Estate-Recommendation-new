/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MarketplaceCategory, Property, TransactionType } from '../types/property.ts';
import { normalizeLocalityName } from './amenities.ts';
import {
  CATEGORY_FALLBACK_IMAGES,
  DEFAULT_FALLBACK_IMAGE,
  MARKETPLACE_CATEGORY_FALLBACK_IMAGES,
  resolvePropertyImageUrl,
} from './imageUtils.ts';
import { resolveMarketplaceCategory, resolveTransactionType } from './marketplaceHelpers.ts';
import { getPropertySourceInfo } from './propertySource.ts';

export type DataProvenanceState =
  | 'original_source'
  | 'verified'
  | 'illustrative_demo'
  | 'historical'
  | 'unavailable';

export interface ProvenanceBadgeDescriptor {
  state: DataProvenanceState;
  shortLabel: string;
  description: string;
  textClass: string;
  surfaceClass: string;
  dotColorClass: string;
}

export const PROVENANCE_STATE_META: Record<DataProvenanceState, ProvenanceBadgeDescriptor> = {
  original_source: {
    state: 'original_source',
    shortLabel: 'Original Source Data',
    description: 'Submitted directly by owner, agent, or imported CSV record.',
    textClass: 'text-slate-800',
    surfaceClass: 'bg-slate-50 border-slate-200 text-slate-800',
    dotColorClass: 'bg-slate-600',
  },
  verified: {
    state: 'verified',
    shortLabel: 'Verified Information',
    description: 'Reviewed and confirmed by CivicRealms verification workflow.',
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    dotColorClass: 'bg-emerald-600',
  },
  illustrative_demo: {
    state: 'illustrative_demo',
    shortLabel: 'Illustrative Demo Enrichment',
    description: 'Academic demo value/rubric where source attributes were absent — confirmation required.',
    textClass: 'text-[#0F2744]',
    surfaceClass: 'bg-sky-50 border-sky-200 text-sky-950',
    dotColorClass: 'bg-sky-600',
  },
  historical: {
    state: 'historical',
    shortLabel: 'Historical Information',
    description: 'Archival April–July 2022 Bengaluru dataset record (not live availability).',
    textClass: 'text-amber-900',
    surfaceClass: 'bg-amber-50 border-amber-200 text-amber-950',
    dotColorClass: 'bg-amber-600',
  },
  unavailable: {
    state: 'unavailable',
    shortLabel: 'Unavailable Information',
    description: 'Missing from source record and intentionally not fabricated.',
    textClass: 'text-rose-900',
    surfaceClass: 'bg-rose-50/70 border-rose-200 text-rose-900',
    dotColorClass: 'bg-rose-500',
  },
};

/**
 * Trustworthy Bengaluru locality reference coordinates sourced strictly from
 * verified locality reference profiles in the codebase. Never uses random GPS points.
 */
export const TRUSTWORTHY_BENGALURU_LOCALITY_CENTROIDS: Record<
  string,
  { lat: number; lng: number; referenceNote: string }
> = {
  Koramangala: { lat: 12.9352, lng: 77.6245, referenceNote: 'Koramangala locality centroid' },
  Indiranagar: { lat: 12.9784, lng: 77.6408, referenceNote: 'Indiranagar locality centroid' },
  'HSR Layout': { lat: 12.9121, lng: 77.6446, referenceNote: 'HSR Layout locality centroid' },
  Whitefield: { lat: 12.9698, lng: 77.75, referenceNote: 'Whitefield locality centroid' },
  'Electronic City': { lat: 12.8452, lng: 77.6602, referenceNote: 'Electronic City locality centroid' },
  Malleshwaram: { lat: 13.0031, lng: 77.5643, referenceNote: 'Malleshwaram locality centroid' },
  Jayanagar: { lat: 12.9299, lng: 77.5838, referenceNote: 'Jayanagar locality centroid' },
  Bellandur: { lat: 12.9255, lng: 77.6762, referenceNote: 'Bellandur locality centroid' },
  Rajajinagar: { lat: 12.9982, lng: 77.553, referenceNote: 'Rajajinagar locality centroid' },
  Hebbal: { lat: 13.0358, lng: 77.597, referenceNote: 'Hebbal locality centroid' },
  'BTM Layout': { lat: 12.9166, lng: 77.6101, referenceNote: 'BTM Layout locality centroid' },
  Marathahalli: { lat: 12.9569, lng: 77.7011, referenceNote: 'Marathahalli locality centroid' },
  Yelahanka: { lat: 13.1007, lng: 77.5963, referenceNote: 'Yelahanka locality centroid' },
  'JP Nagar': { lat: 12.9063, lng: 77.5857, referenceNote: 'JP Nagar locality centroid' },
  Banashankari: { lat: 12.9255, lng: 77.5468, referenceNote: 'Banashankari locality centroid' },
  Domlur: { lat: 12.9609, lng: 77.6387, referenceNote: 'Domlur locality centroid' },
  'Sarjapur Road': { lat: 12.9116, lng: 77.6845, referenceNote: 'Sarjapur Road locality centroid' },
  Peenya: { lat: 13.0285, lng: 77.5194, referenceNote: 'Peenya Industrial locality centroid' },
};

export interface LivabilityRubricItem {
  criterion: 'Connectivity' | 'Nearby Facilities' | 'Neighbourhood Convenience' | 'Essential Services';
  scoreOutOf25Tenths: number; // 0.0 to 2.5
  maxPoints: number; // 2.5
  rationale: string;
}

export interface CommunityEnrichment {
  available: boolean;
  isIllustrativeDemo: boolean;
  provenanceState: DataProvenanceState;
  scoreOutOfTen: number | null;
  scoreOutOfHundred: number | null;
  label: string;
  note: string;
  rubric: LivabilityRubricItem[];
}

export interface CoordinatesEnrichment {
  available: boolean;
  isApproximateLocalityCenter: boolean;
  provenanceState: DataProvenanceState;
  coordinates: [number, number] | null;
  formattedCoords: string;
  label: string;
  precisionNote: string;
  resolvedLocalityName: string | null;
}

export interface AmenitiesEnrichment {
  available: boolean;
  isIllustrativeDemo: boolean;
  provenanceState: DataProvenanceState;
  amenities: string[];
  label: string;
  note: string;
}

export interface DepositEnrichment {
  status: 'illustrative_demo' | 'original_or_verified' | 'not_applicable' | 'not_available';
  provenanceState: DataProvenanceState;
  amountInr: number | null;
  multiplierMonths: number | null;
  isConfigurable: boolean;
  displayValue: string;
  label: string;
  assumptionNote: string;
}

export interface ImageEnrichment {
  available: boolean;
  isIllustrative: boolean;
  provenanceState: DataProvenanceState;
  imageUrl: string;
  fallbackUrl: string;
  label: string;
}

export interface PropertyDemoEnrichment {
  propertyId: string;
  transactionType: TransactionType;
  marketplaceCategory: MarketplaceCategory;
  overallProvenanceState: DataProvenanceState;
  community: CommunityEnrichment;
  coordinates: CoordinatesEnrichment;
  amenities: AmenitiesEnrichment;
  deposit: DepositEnrichment;
  image: ImageEnrichment;
}

export interface DemoEnrichmentOptions {
  depositMultiplierMonths?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hasValidBengaluruCoordinates(coords?: [number, number] | null): coords is [number, number] {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lat, lng] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return lat >= 12.5 && lat <= 13.5 && lng >= 77.2 && lng <= 78.0;
}

function resolveTrustworthyCentroid(localityRaw?: string | null): {
  canonicalLocality: string;
  lat: number;
  lng: number;
  referenceNote: string;
} | null {
  const canonical = normalizeLocalityName(localityRaw);
  if (!canonical || canonical === 'All Localities') return null;
  const match = TRUSTWORTHY_BENGALURU_LOCALITY_CENTROIDS[canonical];
  if (!match) return null;
  return { canonicalLocality: canonical, ...match };
}

function buildCommunityEnrichment(property: Property): CommunityEnrichment {
  const sourceInfo = getPropertySourceInfo(property);

  if (sourceInfo.isHistorical) {
    return {
      available: false,
      isIllustrativeDemo: false,
      provenanceState: 'historical',
      scoreOutOfTen: null,
      scoreOutOfHundred: null,
      label: 'Unavailable (Historical 2022 CSV)',
      note: 'Community livability scores were not present in the April–July 2022 source CSV and are never fabricated.',
      rubric: [],
    };
  }

  const hasNumericScore =
    Number.isFinite(property.communityScore) && property.communityScore > 0;

  if (!sourceInfo.isSample) {
    if (sourceInfo.communityDataUnknown || !hasNumericScore) {
      return {
        available: false,
        isIllustrativeDemo: false,
        provenanceState: 'unavailable',
        scoreOutOfTen: null,
        scoreOutOfHundred: null,
        label: 'Unavailable',
        note: 'Community livability data was not collected for this listing.',
        rubric: [],
      };
    }

    const scoreOutOfTen = Number((clamp(property.communityScore, 0, 100) / 10).toFixed(1));
    const breakdown = property.communityBreakdown;
    const rubric: LivabilityRubricItem[] = [
      {
        criterion: 'Connectivity',
        scoreOutOf25Tenths: Number(((clamp(breakdown?.walkabilityAndTransit ?? 75, 0, 100) / 100) * 2.5).toFixed(1)),
        maxPoints: 2.5,
        rationale: property.transport?.metroConnectivity
          ? `${property.transport.distanceToMetroKm} km to ${property.transport.nearestMetroStation}`
          : property.transport?.busStopProximity || 'Local BMTC bus access',
      },
      {
        criterion: 'Nearby Facilities',
        scoreOutOf25Tenths: Number(((clamp(breakdown?.socialAndDining ?? 75, 0, 100) / 100) * 2.5).toFixed(1)),
        maxPoints: 2.5,
        rationale: `Social, dining, and neighbourhood commercial access around ${property.locality}`,
      },
      {
        criterion: 'Neighbourhood Convenience',
        scoreOutOf25Tenths: Number(((clamp(breakdown?.safetyAndLighting ?? 75, 0, 100) / 100) * 2.5).toFixed(1)),
        maxPoints: 2.5,
        rationale: `Street lighting, local hub distance (${property.distance >= 0 ? `${property.distance} km` : 'unverified'}), and walkability`,
      },
      {
        criterion: 'Essential Services',
        scoreOutOf25Tenths: Number(
          ((clamp(((breakdown?.civicInfrastructure ?? 75) + (breakdown?.noiseAndCleanliness ?? 75)) / 2, 0, 100) / 100) * 2.5).toFixed(1)
        ),
        maxPoints: 2.5,
        rationale: 'Power reliability, water access, security, and civic maintenance',
      },
    ];

    return {
      available: true,
      isIllustrativeDemo: false,
      provenanceState: sourceInfo.isVerifiedListing ? 'verified' : 'original_source',
      scoreOutOfTen,
      scoreOutOfHundred: Math.round(property.communityScore),
      label: sourceInfo.isVerifiedListing ? 'Verified Measurement' : 'Submitted Assessment (Pending Verification)',
      note: sourceInfo.isVerifiedListing
        ? 'Verified community livability index across safety, transit, dining, and civic utilities.'
        : 'Owner/source community metrics awaiting formal verification.',
      rubric,
    };
  }

  // Illustrative demo sample score (/10 rubric)
  const breakdown = property.communityBreakdown;
  const walkabilityRaw = clamp(breakdown?.walkabilityAndTransit ?? property.communityScore ?? 80, 30, 100);
  const socialRaw = clamp(breakdown?.socialAndDining ?? property.communityScore ?? 78, 30, 100);
  const safetyRaw = clamp(breakdown?.safetyAndLighting ?? property.communityScore ?? 82, 30, 100);
  const civicRaw = clamp(
    ((breakdown?.civicInfrastructure ?? 80) + (breakdown?.noiseAndCleanliness ?? 80)) / 2,
    30,
    100
  );

  const connectivityPts = Number(((walkabilityRaw / 100) * 2.5).toFixed(1));
  const facilitiesPts = Number(((socialRaw / 100) * 2.5).toFixed(1));
  const conveniencePts = Number(((safetyRaw / 100) * 2.5).toFixed(1));
  const essentialPts = Number(((civicRaw / 100) * 2.5).toFixed(1));
  const totalOutOfTen = Number(
    clamp(connectivityPts + facilitiesPts + conveniencePts + essentialPts, 1, 10).toFixed(1)
  );

  return {
    available: true,
    isIllustrativeDemo: true,
    provenanceState: 'illustrative_demo',
    scoreOutOfTen: totalOutOfTen,
    scoreOutOfHundred: Math.round(property.communityScore || totalOutOfTen * 10),
    label: 'Illustrative Demo Score',
    note: 'Illustrative Demo Score out of 10 using a transparent academic rubric — not a verified field audit.',
    rubric: [
      {
        criterion: 'Connectivity',
        scoreOutOf25Tenths: connectivityPts,
        maxPoints: 2.5,
        rationale: property.transport?.metroConnectivity
          ? `Metro ${property.transport.distanceToMetroKm} km · ${property.transport.busStopProximity}`
          : property.transport?.busStopProximity || 'Bus corridor transit access',
      },
      {
        criterion: 'Nearby Facilities',
        scoreOutOf25Tenths: facilitiesPts,
        maxPoints: 2.5,
        rationale: `Campus, healthcare, retail & dining options in ${property.locality}`,
      },
      {
        criterion: 'Neighbourhood Convenience',
        scoreOutOf25Tenths: conveniencePts,
        maxPoints: 2.5,
        rationale: Number.isFinite(property.distance) && property.distance >= 0
          ? `${property.distance} km to ${property.nearestHub || 'local commercial hub'} · street lighting`
          : `Local hub proximity & street safety context`,
      },
      {
        criterion: 'Essential Services',
        scoreOutOf25Tenths: essentialPts,
        maxPoints: 2.5,
        rationale: 'Power backup, water supply reliability, and municipal civic upkeep',
      },
    ],
  };
}

function buildCoordinatesEnrichment(property: Property): CoordinatesEnrichment {
  const sourceInfo = getPropertySourceInfo(property);
  const centroid = resolveTrustworthyCentroid(property.locality);
  const hasValidRaw = hasValidBengaluruCoordinates(property.coordinates);

  if (sourceInfo.isHistorical || property.specs?.historicalDataset?.coordinatesAvailable === false) {
    return {
      available: false,
      isApproximateLocalityCenter: false,
      provenanceState: 'historical',
      coordinates: null,
      formattedCoords: 'Location coordinates unavailable',
      label: 'Location coordinates unavailable',
      precisionNote: 'April–July 2022 CSV records exclude GPS latitude/longitude coordinates.',
      resolvedLocalityName: centroid?.canonicalLocality || null,
    };
  }

  if (!sourceInfo.isSample) {
    const isGenuineApprox =
      sourceInfo.isGenuineManualImport &&
      centroid !== null &&
      (!hasValidRaw ||
        (Math.abs(property.coordinates[0] - centroid.lat) < 0.00025 &&
          Math.abs(property.coordinates[1] - centroid.lng) < 0.00025));

    if (sourceInfo.isVerifiedListing && hasValidRaw && !isGenuineApprox) {
      return {
        available: true,
        isApproximateLocalityCenter: false,
        provenanceState: 'verified',
        coordinates: [property.coordinates[0], property.coordinates[1]],
        formattedCoords: `${property.coordinates[0].toFixed(4)}, ${property.coordinates[1].toFixed(4)}`,
        label: 'Verified Property Coordinates',
        precisionNote: 'Verified listing location pin.',
        resolvedLocalityName: centroid?.canonicalLocality || normalizeLocalityName(property.locality) || null,
      };
    }

    if (hasValidRaw && !isGenuineApprox) {
      return {
        available: true,
        isApproximateLocalityCenter: false,
        provenanceState: 'original_source',
        coordinates: [property.coordinates[0], property.coordinates[1]],
        formattedCoords: `${property.coordinates[0].toFixed(4)}, ${property.coordinates[1].toFixed(4)}`,
        label: 'Owner-Submitted Coordinates (Pending Verification)',
        precisionNote: 'Location provided on listing submission; exact site check pending.',
        resolvedLocalityName: centroid?.canonicalLocality || normalizeLocalityName(property.locality) || null,
      };
    }

    if (centroid) {
      return {
        available: true,
        isApproximateLocalityCenter: true,
        provenanceState: 'illustrative_demo',
        coordinates: [centroid.lat, centroid.lng],
        formattedCoords: `${centroid.lat.toFixed(4)}, ${centroid.lng.toFixed(4)}`,
        label: 'Approximate locality location — not exact property coordinates',
        precisionNote: `Derived from verified ${centroid.canonicalLocality} reference centre coordinates.`,
        resolvedLocalityName: centroid.canonicalLocality,
      };
    }

    return {
      available: false,
      isApproximateLocalityCenter: false,
      provenanceState: 'unavailable',
      coordinates: null,
      formattedCoords: 'Location coordinates unavailable',
      label: 'Location coordinates unavailable',
      precisionNote: 'Exact GPS coordinates missing and locality is unmapped.',
      resolvedLocalityName: null,
    };
  }

  // Sample / demo property: never claim exact property GPS; fall back only to verified locality centroid
  if (!centroid && !hasValidRaw) {
    return {
      available: false,
      isApproximateLocalityCenter: false,
      provenanceState: 'unavailable',
      coordinates: null,
      formattedCoords: 'Location coordinates unavailable',
      label: 'Location coordinates unavailable',
      precisionNote: 'Locality is unknown or unmapped in Bengaluru reference table.',
      resolvedLocalityName: null,
    };
  }

  if (!centroid) {
    // Unknown/unmapped locality on demo entry -> treat as unavailable if locality is not mapped
    return {
      available: false,
      isApproximateLocalityCenter: false,
      provenanceState: 'unavailable',
      coordinates: null,
      formattedCoords: 'Location coordinates unavailable',
      label: 'Location coordinates unavailable',
      precisionNote: `Locality "${property.locality || 'Unknown'}" is unmapped in reference coordinates.`,
      resolvedLocalityName: null,
    };
  }

  const chosenCoords: [number, number] = hasValidRaw
    ? [property.coordinates[0], property.coordinates[1]]
    : [centroid.lat, centroid.lng];

  return {
    available: true,
    isApproximateLocalityCenter: true,
    provenanceState: 'illustrative_demo',
    coordinates: chosenCoords,
    formattedCoords: `${chosenCoords[0].toFixed(4)}, ${chosenCoords[1].toFixed(4)}`,
    label: 'Approximate locality location — not exact property coordinates',
    precisionNote: `Mapped to verified ${centroid.canonicalLocality} reference area (${centroid.lat.toFixed(4)}, ${centroid.lng.toFixed(4)}) for demonstration positioning.`,
    resolvedLocalityName: centroid.canonicalLocality,
  };
}

const PLOTS_LAND_CORE_AMENITIES = [
  'Paved Internal Roads',
  'Street Lighting',
  '24/7 Security & CCTV',
  'Underground Power & Water Supply',
  'Rainwater Drainage',
];

const INDUSTRIAL_CORE_AMENITIES = [
  '3-Phase Industrial Power',
  'Dedicated Loading Dock',
  'Power Backup',
  '24/7 Security & CCTV',
  'Heavy Vehicle Parking',
];

const RETAIL_SHOP_CORE_AMENITIES = [
  'Street-Facing Display Frontage',
  'Power Backup',
  '24/7 Security & CCTV',
  'Visitor Parking',
];

const DISALLOWED_FOR_PLOTS = [
  'swimming pool',
  'elevator',
  'air conditioning',
  'ac',
  'food',
  'meals',
  'laundry',
  'housekeeping',
  'attached washroom',
  'study desk',
  'gym',
  'coworking',
  'conference',
  'biometric',
  'club house',
  'clubhouse',
];

const DISALLOWED_FOR_INDUSTRIAL = [
  'swimming pool',
  'food',
  'meals',
  'laundry',
  'housekeeping',
  'attached washroom',
  'study desk',
  'gym',
  'club house',
];

const DISALLOWED_FOR_RETAIL = [
  'swimming pool',
  'food / 3 meals',
  'laundry',
  'housekeeping',
  'attached washroom',
  'study desk',
  'gym',
  'biometric',
];

function sanitizeAmenitiesForCategory(
  rawAmenities: string[],
  marketplaceCategory: MarketplaceCategory
): string[] {
  const raw = Array.isArray(rawAmenities) ? rawAmenities.filter(Boolean) : [];
  if (marketplaceCategory === 'Plots & Land') {
    const filtered = raw.filter(
      (item) => !DISALLOWED_FOR_PLOTS.some((bad) => item.toLowerCase().includes(bad))
    );
    const merged = [...filtered];
    for (const core of PLOTS_LAND_CORE_AMENITIES) {
      if (!merged.some((a) => a.toLowerCase() === core.toLowerCase())) {
        merged.push(core);
      }
      if (merged.length >= 6) break;
    }
    return merged;
  }

  if (marketplaceCategory === 'Industrial Properties') {
    const filtered = raw.filter(
      (item) => !DISALLOWED_FOR_INDUSTRIAL.some((bad) => item.toLowerCase().includes(bad))
    );
    const merged = [...filtered];
    for (const core of INDUSTRIAL_CORE_AMENITIES) {
      if (!merged.some((a) => a.toLowerCase() === core.toLowerCase())) {
        merged.push(core);
      }
      if (merged.length >= 6) break;
    }
    return merged;
  }

  if (marketplaceCategory === 'Shops & Retail Spaces') {
    const filtered = raw.filter(
      (item) => !DISALLOWED_FOR_RETAIL.some((bad) => item.toLowerCase().includes(bad))
    );
    const merged = [...filtered];
    for (const core of RETAIL_SHOP_CORE_AMENITIES) {
      if (!merged.some((a) => a.toLowerCase() === core.toLowerCase())) {
        merged.push(core);
      }
      if (merged.length >= 5) break;
    }
    return merged;
  }

  if (raw.length > 0) return raw;

  if (marketplaceCategory === 'PG & Co-Living') {
    return ['High-Speed WiFi', 'Power Backup', '24/7 Security & CCTV', 'Daily Housekeeping', 'RO Drinking Water'];
  }
  if (marketplaceCategory === 'Commercial Office Spaces') {
    return ['High-Speed WiFi', 'Power Backup', 'Air Conditioning', '24/7 Security & CCTV', 'Elevator'];
  }
  return ['Power Backup', '24/7 Security & CCTV', 'Covered Parking', '24/7 Water Supply'];
}

function buildAmenitiesEnrichment(
  property: Property,
  marketplaceCategory: MarketplaceCategory
): AmenitiesEnrichment {
  const sourceInfo = getPropertySourceInfo(property);
  const rawAmenities = Array.isArray(property.amenities) ? property.amenities.filter(Boolean) : [];

  if (sourceInfo.isHistorical || property.specs?.historicalDataset?.amenitiesAvailable === false) {
    return {
      available: false,
      isIllustrativeDemo: false,
      provenanceState: 'historical',
      amenities: [],
      label: 'Amenities unavailable',
      note: 'Amenity checklists were absent in the April–July 2022 source CSV.',
    };
  }

  if (!sourceInfo.isSample) {
    if (rawAmenities.length === 0) {
      return {
        available: false,
        isIllustrativeDemo: false,
        provenanceState: 'unavailable',
        amenities: [],
        label: 'Amenities unavailable',
        note: 'No amenities were provided in the listing record.',
      };
    }
    return {
      available: true,
      isIllustrativeDemo: false,
      provenanceState: sourceInfo.isVerifiedListing ? 'verified' : 'original_source',
      amenities: rawAmenities,
      label: sourceInfo.isVerifiedListing ? 'Verified Amenities' : 'Owner-Submitted Amenities',
      note: sourceInfo.isVerifiedListing
        ? 'Confirmed amenities on verified listing.'
        : 'Submitted by provider; confirm specifics on site visit.',
    };
  }

  return {
    available: true,
    isIllustrativeDemo: true,
    provenanceState: 'illustrative_demo',
    amenities: sanitizeAmenitiesForCategory(rawAmenities, marketplaceCategory),
    label: 'Illustrative Demo Amenities — confirmation required',
    note: `Representative facilities tailored to ${marketplaceCategory}; confirm actual inclusions with the provider.`,
  };
}

export function getDefaultDepositMultiplierMonths(property: Property): number {
  if (property.category === 'Student PG') return 2;
  if (property.category === 'Commercial') return 6;
  return 3;
}

function buildDepositEnrichment(
  property: Property,
  transactionType: TransactionType,
  options?: DemoEnrichmentOptions
): DepositEnrichment {
  const sourceInfo = getPropertySourceInfo(property);

  if (transactionType === 'Buy') {
    return {
      status: 'not_applicable',
      provenanceState: sourceInfo.isSample ? 'illustrative_demo' : sourceInfo.isVerifiedListing ? 'verified' : 'original_source',
      amountInr: null,
      multiplierMonths: null,
      isConfigurable: false,
      displayValue: 'Not applicable',
      label: 'Not applicable',
      assumptionNote: 'Security deposits apply only to rental agreements, not freehold/sale purchases.',
    };
  }

  if (sourceInfo.isHistorical || property.specs?.historicalDataset?.depositAvailable === false) {
    return {
      status: 'not_available',
      provenanceState: 'historical',
      amountInr: null,
      multiplierMonths: null,
      isConfigurable: false,
      displayValue: 'Not available',
      label: 'Not available',
      assumptionNote: 'Security deposit amounts were omitted from the April–July 2022 CSV dataset.',
    };
  }

  const validMonthlyRent = Number.isFinite(property.rent) && property.rent > 0;
  const validRawDeposit = Number.isFinite(property.deposit) && property.deposit >= 0;

  if (!sourceInfo.isSample) {
    if (!validRawDeposit || (!validMonthlyRent && property.deposit <= 0)) {
      return {
        status: 'not_available',
        provenanceState: 'unavailable',
        amountInr: null,
        multiplierMonths: null,
        isConfigurable: false,
        displayValue: 'Not available',
        label: 'Not available',
        assumptionNote: 'Deposit figure unavailable on source listing.',
      };
    }

    const derivedMonths = validMonthlyRent
      ? Number((property.deposit / property.rent).toFixed(1))
      : null;

    return {
      status: 'original_or_verified',
      provenanceState: sourceInfo.isVerifiedListing ? 'verified' : 'original_source',
      amountInr: Math.round(property.deposit),
      multiplierMonths: derivedMonths,
      isConfigurable: false,
      displayValue: `₹${Math.round(property.deposit).toLocaleString('en-IN')}`,
      label: sourceInfo.isVerifiedListing ? 'Verified Security Deposit' : 'Provider-Stated Deposit',
      assumptionNote: derivedMonths
        ? `Provider-declared deposit (${derivedMonths}× monthly rent).`
        : 'Provider-declared security deposit.',
    };
  }

  // Sample / demo Rent listing
  if (!validMonthlyRent) {
    return {
      status: 'not_available',
      provenanceState: 'unavailable',
      amountInr: null,
      multiplierMonths: null,
      isConfigurable: false,
      displayValue: 'Not available',
      label: 'Not available',
      assumptionNote: 'Monthly rent is missing or zero, so deposit cannot be estimated.',
    };
  }

  const hasExplicitMultiplier =
    typeof options?.depositMultiplierMonths === 'number' &&
    Number.isFinite(options.depositMultiplierMonths) &&
    options.depositMultiplierMonths > 0;

  const activeMonths = hasExplicitMultiplier
    ? clamp(Math.round(options!.depositMultiplierMonths! * 10) / 10, 1, 12)
    : property.deposit > 0
      ? clamp(Number((property.deposit / property.rent).toFixed(1)), 1, 12)
      : getDefaultDepositMultiplierMonths(property);

  const amountInr = hasExplicitMultiplier
    ? Math.round(property.rent * activeMonths)
    : property.deposit > 0
      ? Math.round(property.deposit)
      : Math.round(property.rent * activeMonths);

  return {
    status: 'illustrative_demo',
    provenanceState: 'illustrative_demo',
    amountInr,
    multiplierMonths: activeMonths,
    isConfigurable: true,
    displayValue: `₹${amountInr.toLocaleString('en-IN')}`,
    label: 'Illustrative Deposit Estimate — confirm with property provider',
    assumptionNote: `Computed from ₹${Math.round(property.rent).toLocaleString('en-IN')}/mo × ${activeMonths} months deposit multiplier.`,
  };
}

function buildImageEnrichment(
  property: Property,
  marketplaceCategory: MarketplaceCategory
): ImageEnrichment {
  const sourceInfo = getPropertySourceInfo(property);
  const categoryFallback =
    MARKETPLACE_CATEGORY_FALLBACK_IMAGES[marketplaceCategory] ||
    CATEGORY_FALLBACK_IMAGES[property.category] ||
    DEFAULT_FALLBACK_IMAGE;

  if (sourceInfo.isHistorical || property.specs?.historicalDataset?.imageAvailable === false) {
    return {
      available: false,
      isIllustrative: false,
      provenanceState: 'historical',
      imageUrl: DEFAULT_FALLBACK_IMAGE,
      fallbackUrl: DEFAULT_FALLBACK_IMAGE,
      label: 'Property photograph unavailable (Historical 2022 CSV)',
    };
  }

  if (!sourceInfo.isSample) {
    const hasExplicitPhoto = typeof property.imageUrl === 'string' && property.imageUrl.trim() !== '';
    if (hasExplicitPhoto) {
      return {
        available: true,
        isIllustrative: false,
        provenanceState: sourceInfo.isVerifiedListing ? 'verified' : 'original_source',
        imageUrl: resolvePropertyImageUrl(property.imageUrl, property.category),
        fallbackUrl: categoryFallback,
        label: sourceInfo.isVerifiedListing
          ? 'Verified Listing Photograph'
          : 'Owner-Submitted Photograph (Pending Verification)',
      };
    }

    return {
      available: true,
      isIllustrative: true,
      provenanceState: 'illustrative_demo',
      imageUrl: categoryFallback,
      fallbackUrl: DEFAULT_FALLBACK_IMAGE,
      label: 'Illustrative Property Image — not an actual listing photograph',
    };
  }

  // Sample / demo listing: upgrade segment-specific image if generic stock image is mismatched
  let selectedUrl = resolvePropertyImageUrl(property.imageUrl, property.category);
  if (
    marketplaceCategory === 'Plots & Land' ||
    marketplaceCategory === 'Industrial Properties' ||
    marketplaceCategory === 'Shops & Retail Spaces'
  ) {
    selectedUrl = MARKETPLACE_CATEGORY_FALLBACK_IMAGES[marketplaceCategory];
  }

  return {
    available: true,
    isIllustrative: true,
    provenanceState: 'illustrative_demo',
    imageUrl: selectedUrl,
    fallbackUrl: categoryFallback,
    label: 'Illustrative Property Image — not an actual listing photograph',
  };
}

export function getPropertyDemoEnrichment(
  property: Property,
  options?: DemoEnrichmentOptions
): PropertyDemoEnrichment {
  const sourceInfo = getPropertySourceInfo(property);
  const transactionType = resolveTransactionType(property);
  const marketplaceCategory = resolveMarketplaceCategory(property);

  const overallProvenanceState: DataProvenanceState = sourceInfo.isHistorical
    ? 'historical'
    : sourceInfo.isSample
      ? 'illustrative_demo'
      : sourceInfo.isVerifiedListing
        ? 'verified'
        : 'original_source';

  return {
    propertyId: property.id,
    transactionType,
    marketplaceCategory,
    overallProvenanceState,
    community: buildCommunityEnrichment(property),
    coordinates: buildCoordinatesEnrichment(property),
    amenities: buildAmenitiesEnrichment(property, marketplaceCategory),
    deposit: buildDepositEnrichment(property, transactionType, options),
    image: buildImageEnrichment(property, marketplaceCategory),
  };
}
