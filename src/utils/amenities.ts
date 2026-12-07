import { ALL_AVAILABLE_AMENITIES, BENGALURU_LOCALITIES } from '../data/initialProperties.ts';
import type {
  MarketplaceCategory,
  PreferredBhkOption,
  PreferredFurnishingOption,
  Property,
  PropertyCategory,
  PropertySourceCategory,
  TransactionType,
} from '../types/property.ts';
import {
  getPropertySourceInfo,
  isHistoricalDatasetProperty,
} from './propertySource.ts';
import {
  getEffectivePropertyAmount,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from './marketplaceHelpers.ts';

export type AmenityMatchMode = 'all' | 'any';

export type PropertySubType =
  | 'All'
  | 'PG / Co-Living'
  | 'Apartment'
  | 'House / Villa'
  | 'Office'
  | 'Coworking'
  | 'Shop / Retail';

export const PROPERTY_SUB_TYPES: PropertySubType[] = [
  'All',
  'PG / Co-Living',
  'Apartment',
  'House / Villa',
  'Office',
  'Coworking',
  'Shop / Retail',
];

const CANONICAL_AMENITY_ALIASES: Record<string, string[]> = {
  'High-Speed WiFi': [
    'wifi',
    'wi-fi',
    'wi fi',
    'high speed wifi',
    'high-speed wifi',
    'high speed wi-fi',
    'high-speed wi-fi',
    'broadband',
    'fiber internet',
    'high speed internet',
    'internet',
  ],
  'Power Backup': [
    'power backup',
    'power back-up',
    'power back up',
    'dg backup',
    'generator backup',
    'ups backup',
    'backup power',
    '24/7 power backup',
    '24x7 power backup',
  ],
  'Air Conditioning': [
    'ac',
    'a/c',
    'air conditioning',
    'air-conditioning',
    'air conditioned',
    'central ac',
    'central air conditioning',
    'vrv ac',
  ],
  '24/7 Security & CCTV': [
    '24/7 security & cctv',
    '24x7 security & cctv',
    'security & cctv',
    '24/7 security',
    '24x7 security',
    '24/7 cctv',
    '24x7 cctv',
    'cctv',
    'cctv surveillance',
    'security',
    'gated security',
    'manned security',
  ],
  'Attached Washroom': [
    'attached washroom',
    'attached bathroom',
    'attached toilet',
    'ensuite washroom',
    'ensuite bathroom',
  ],
  'Food / 3 Meals Included': [
    'food / 3 meals included',
    'food',
    'meals',
    '3 meals',
    'meals included',
    'mess facility',
    'homely food',
  ],
  'Daily Housekeeping': [
    'daily housekeeping',
    'housekeeping',
    'room cleaning',
    'daily cleaning',
  ],
  Elevator: [
    'elevator',
    'elevators',
    'lift',
    'lifts',
    'passenger lift',
    'passenger elevator',
  ],
  'Covered Parking': [
    'covered parking',
    'car parking',
    'basement parking',
    'reserved parking',
    'parking',
    '4-wheeler parking',
    'four-wheeler parking',
  ],
  'Gym Access': [
    'gym access',
    'gym',
    'gymnasium',
    'fitness center',
    'fitness centre',
    'fitness room',
  ],
  'Swimming Pool': ['swimming pool', 'pool'],
  'Conference Rooms': [
    'conference rooms',
    'conference room',
    'meeting rooms',
    'meeting room',
    'boardroom',
    'boardrooms',
    'board room',
  ],
  'Coworking Lounge': [
    'coworking lounge',
    'co-working lounge',
    'coworking',
    'co-working',
    'shared lounge',
  ],
  'Biometric Entry': [
    'biometric entry',
    'biometric access',
    'biometric',
    'access card',
    'keycard access',
  ],
  'Cafeteria & Pantry': [
    'cafeteria & pantry',
    'cafeteria',
    'pantry',
    'coffee bar',
    'dry pantry',
  ],
  'Two-Wheeler Parking': [
    'two-wheeler parking',
    'two wheeler parking',
    '2-wheeler parking',
    '2 wheeler parking',
    'bike parking',
    'scooter parking',
  ],
  'Library Reading Room': [
    'library reading room',
    'library',
    'reading room',
    'study room',
  ],
};

const CANONICAL_LOCALITY_ALIASES: Record<string, string[]> = {
  Koramangala: ['koramangala', 'koramangla', 'kormangala', 'koramangalam'],
  Indiranagar: ['indiranagar', 'indira nagar', 'indranagar', 'hal 2nd stage'],
  'HSR Layout': ['hsr layout', 'hsr', 'hsr sector'],
  Whitefield: ['whitefield', 'white field', 'itpl', 'varthur', 'hope farm'],
  'Electronic City': [
    'electronic city',
    'electronics city',
    'e city',
    'e-city',
    'ecity',
    'neeladri',
    'doddathoguru',
  ],
  Malleshwaram: ['malleshwaram', 'malleswaram', 'malleshwar'],
  Jayanagar: ['jayanagar', 'jaya nagar'],
  Bellandur: ['bellandur', 'belandur', 'bellanduru', 'ecospace'],
  Rajajinagar: ['rajajinagar', 'rajaji nagar'],
  Hebbal: ['hebbal', 'hebala', 'manyata'],
  'BTM Layout': ['btm layout', 'btm', 'btm 2nd stage', 'btm 1st stage'],
  Marathahalli: [
    'marathahalli',
    'marathalli',
    'marthahalli',
    'marathahali',
    'spice garden',
  ],
  'JP Nagar': ['jp nagar', 'j p nagar', 'j.p. nagar', 'jayaprakash nagar'],
  Banashankari: ['banashankari', 'bsk'],
  Domlur: ['domlur', 'domluru'],
  'Sarjapur Road': ['sarjapur road', 'sarjapur rd', 'sarjapura road', 'sarjapur'],
  Yelahanka: ['yelahanka', 'yelahanka new town'],
};

function cleanAmenityKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function tokenizeAlphanumeric(value: string): string[] {
  return cleanAmenityKey(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

const LOCALITY_LOOKUP = new Map<string, string>();
for (const canonical of BENGALURU_LOCALITIES) {
  if (canonical === 'All Localities') continue;
  LOCALITY_LOOKUP.set(cleanAmenityKey(canonical), canonical);
  LOCALITY_LOOKUP.set(tokenizeAlphanumeric(canonical).join(' '), canonical);
  LOCALITY_LOOKUP.set(tokenizeAlphanumeric(canonical).join(''), canonical);
}
for (const [canonical, aliases] of Object.entries(CANONICAL_LOCALITY_ALIASES)) {
  LOCALITY_LOOKUP.set(cleanAmenityKey(canonical), canonical);
  LOCALITY_LOOKUP.set(tokenizeAlphanumeric(canonical).join(' '), canonical);
  LOCALITY_LOOKUP.set(tokenizeAlphanumeric(canonical).join(''), canonical);
  for (const alias of aliases) {
    LOCALITY_LOOKUP.set(cleanAmenityKey(alias), canonical);
    LOCALITY_LOOKUP.set(tokenizeAlphanumeric(alias).join(' '), canonical);
    LOCALITY_LOOKUP.set(tokenizeAlphanumeric(alias).join(''), canonical);
  }
}

export function normalizeLocalityName(raw?: string | null): string {
  const collapsed = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  if (cleanAmenityKey(collapsed) === 'all localities') return 'All Localities';

  const exactKey = cleanAmenityKey(collapsed);
  const direct = LOCALITY_LOOKUP.get(exactKey);
  if (direct) return direct;

  const tokenKey = tokenizeAlphanumeric(collapsed).join(' ');
  const tokenDirect = LOCALITY_LOOKUP.get(tokenKey);
  if (tokenDirect) return tokenDirect;

  const compactInput = tokenizeAlphanumeric(collapsed).join('');
  const compactDirect = LOCALITY_LOOKUP.get(compactInput);
  if (compactDirect) return compactDirect;

  // Bounded typo tolerance (<= 2 edits for terms >= 5 chars) against canonical Bengaluru localities
  if (compactInput.length >= 5) {
    let bestCanonical = '';
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const canonical of BENGALURU_LOCALITIES) {
      if (canonical === 'All Localities') continue;
      const compactCanonical = tokenizeAlphanumeric(canonical).join('');
      if (Math.abs(compactInput.length - compactCanonical.length) > 2) continue;
      const dist = levenshteinDistance(compactInput, compactCanonical);
      if (dist <= 2 && dist < bestDistance) {
        bestDistance = dist;
        bestCanonical = canonical;
      }
    }
    if (bestCanonical) return bestCanonical;
  }

  return collapsed;
}

export function propertyMatchesLocality(property: Property, targetLocality: string): boolean {
  const rawTarget = String(targetLocality || '').trim();
  if (!rawTarget || cleanAmenityKey(rawTarget) === 'all localities') return true;

  const normalizedTarget = normalizeLocalityName(rawTarget);
  const normalizedPropLoc = normalizeLocalityName(property.locality);
  if (
    normalizedTarget &&
    normalizedPropLoc &&
    cleanAmenityKey(normalizedTarget) === cleanAmenityKey(normalizedPropLoc)
  ) {
    return true;
  }

  const lowerTarget = rawTarget.toLowerCase();
  const haystack = `${property.locality} ${property.location} ${property.nearestHub}`.toLowerCase();
  if (haystack.includes(lowerTarget)) {
    return true;
  }

  const targetTokens = tokenizeAlphanumeric(rawTarget);
  const haystackTokens = tokenizeAlphanumeric(haystack);
  if (targetTokens.length > 0 && tokensContainPhrase(haystackTokens, targetTokens)) {
    return true;
  }

  // Also check canonical locality phrase inside address/hub (e.g., "Indira Nagar" against address)
  const canonicalAliases = CANONICAL_LOCALITY_ALIASES[normalizedTarget];
  if (canonicalAliases) {
    for (const alias of canonicalAliases) {
      const aliasTokens = tokenizeAlphanumeric(alias);
      if (tokensContainPhrase(haystackTokens, aliasTokens)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Strict locality matching for recommendation eligibility.
 * Normalizes case, whitespace, and known spelling aliases (e.g. "  white field  " -> "Whitefield")
 * and compares strictly against property.locality (falling back to property.location only if locality is blank).
 * Never matches cross-locality references inside nearestHub (e.g. "HSR" mentioned on a Koramangala listing).
 */
export function propertyMatchesLocalityStrict(
  property: Property,
  targetLocality?: string | null
): boolean {
  const rawTarget = String(targetLocality || '').trim();
  if (!rawTarget) return true;

  const normalizedTarget = normalizeLocalityName(rawTarget);
  if (!normalizedTarget || cleanAmenityKey(normalizedTarget) === 'all localities') {
    return true;
  }

  const targetKey = cleanAmenityKey(normalizedTarget);
  const targetCompact = tokenizeAlphanumeric(normalizedTarget).join('');

  const rawPropLocality = String(property.locality || '').trim();
  if (rawPropLocality) {
    const normalizedPropLoc = normalizeLocalityName(rawPropLocality);
    const propKey = cleanAmenityKey(normalizedPropLoc);
    const propCompact = tokenizeAlphanumeric(normalizedPropLoc).join('');
    return propKey === targetKey || (targetCompact.length > 0 && propCompact === targetCompact);
  }

  const fallbackLocationTokens = tokenizeAlphanumeric(String(property.location || ''));
  const targetTokens = tokenizeAlphanumeric(normalizedTarget);
  if (targetTokens.length > 0 && tokensContainPhrase(fallbackLocationTokens, targetTokens)) {
    return true;
  }

  const aliases = CANONICAL_LOCALITY_ALIASES[normalizedTarget];
  if (aliases) {
    for (const alias of aliases) {
      if (tokensContainPhrase(fallbackLocationTokens, tokenizeAlphanumeric(alias))) {
        return true;
      }
    }
  }

  return false;
}

const ALIAS_LOOKUP = new Map<string, string>();
for (const canonical of ALL_AVAILABLE_AMENITIES) {
  ALIAS_LOOKUP.set(cleanAmenityKey(canonical), canonical);
  ALIAS_LOOKUP.set(tokenizeAlphanumeric(canonical).join(' '), canonical);
}
for (const [canonical, aliases] of Object.entries(CANONICAL_AMENITY_ALIASES)) {
  ALIAS_LOOKUP.set(cleanAmenityKey(canonical), canonical);
  ALIAS_LOOKUP.set(tokenizeAlphanumeric(canonical).join(' '), canonical);
  for (const alias of aliases) {
    ALIAS_LOOKUP.set(cleanAmenityKey(alias), canonical);
    ALIAS_LOOKUP.set(tokenizeAlphanumeric(alias).join(' '), canonical);
  }
}

export function normalizeAmenityName(raw: string): string {
  const collapsed = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';

  const exactKey = cleanAmenityKey(collapsed);
  const direct = ALIAS_LOOKUP.get(exactKey);
  if (direct) return direct;

  const tokenKey = tokenizeAlphanumeric(collapsed).join(' ');
  const tokenMatch = ALIAS_LOOKUP.get(tokenKey);
  if (tokenMatch) return tokenMatch;

  return collapsed;
}

export function normalizeAmenitiesList(rawList?: unknown): string[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const canonical = normalizeAmenityName(item);
    if (!canonical) continue;
    const dedupeKey = cleanAmenityKey(canonical);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    normalized.push(canonical);
  }

  return normalized;
}

function tokensContainPhrase(haystackTokens: string[], phraseTokens: string[]): boolean {
  if (phraseTokens.length === 0 || haystackTokens.length < phraseTokens.length) {
    return false;
  }
  for (let i = 0; i <= haystackTokens.length - phraseTokens.length; i++) {
    let matches = true;
    for (let j = 0; j < phraseTokens.length; j++) {
      if (haystackTokens[i + j] !== phraseTokens[j]) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}

/**
 * Checks whether a stored property amenity satisfies a searched/required amenity.
 * Supports canonical normalization, aliases (e.g. Wi-Fi <-> High-Speed WiFi,
 * AC <-> Air Conditioning, Lift <-> Elevator, CCTV <-> 24/7 Security & CCTV),
 * and safe token-boundary phrase matching.
 */
export function amenityMatchesTerm(propertyAmenity: string, requiredAmenity: string): boolean {
  const normProp = normalizeAmenityName(propertyAmenity);
  const normReq = normalizeAmenityName(requiredAmenity);
  if (!normProp || !normReq) return false;

  if (cleanAmenityKey(normProp) === cleanAmenityKey(normReq)) {
    return true;
  }

  const propTokens = tokenizeAlphanumeric(normProp);
  const reqTokens = tokenizeAlphanumeric(normReq);
  if (tokensContainPhrase(propTokens, reqTokens)) {
    return true;
  }

  // Check if the property amenity string contains a known alias phrase of the canonical requirement
  // (e.g., "24x7 CCTV Surveillance" satisfies "24/7 Security & CCTV", while avoiding false
  // matches like "Two-Wheeler Parking" matching "Covered Parking").
  const aliases = CANONICAL_AMENITY_ALIASES[normReq];
  if (aliases) {
    for (const alias of aliases) {
      if (normReq === 'Covered Parking' && alias === 'parking') {
        if (
          propTokens.includes('two') ||
          propTokens.includes('2') ||
          propTokens.includes('bike') ||
          propTokens.includes('scooter')
        ) {
          continue;
        }
      }
      const aliasTokens = tokenizeAlphanumeric(alias);
      if (tokensContainPhrase(propTokens, aliasTokens)) {
        return true;
      }
    }
  }

  return false;
}

export function normalizePropertyCategory(raw?: string | null): PropertyCategory | null {
  const cleaned = cleanAmenityKey(String(raw || ''));
  if (!cleaned || cleaned === 'all' || cleaned === 'any') return null;

  if (
    cleaned === 'student pg' ||
    cleaned === 'pg' ||
    cleaned === 'student' ||
    cleaned === 'hostel' ||
    cleaned === 'co-living pg' ||
    cleaned === 'coliving pg'
  ) {
    return 'Student PG';
  }

  if (
    cleaned === 'residential' ||
    cleaned === 'apartment' ||
    cleaned === 'flat' ||
    cleaned === 'villa' ||
    cleaned === 'house' ||
    cleaned === 'independent house'
  ) {
    return 'Residential';
  }

  if (
    cleaned === 'commercial' ||
    cleaned === 'office' ||
    cleaned === 'coworking' ||
    cleaned === 'co-working' ||
    cleaned === 'commercial office' ||
    cleaned === 'shop' ||
    cleaned === 'retail' ||
    cleaned === 'commercial unit' ||
    cleaned === 'business'
  ) {
    return 'Commercial';
  }

  return null;
}

function extractBhkNumber(property: Property): number | null {
  if (property.category !== 'Residential' || property.specs?.pgRoomSharing) {
    return null;
  }
  const histBhk = property.specs?.historicalDataset?.bhk;
  if (typeof histBhk === 'number' && Number.isFinite(histBhk) && histBhk > 0) {
    return Math.round(histBhk);
  }
  const texts = [
    property.specs?.residentialBhk || '',
    property.specs?.occupancyOrType || '',
    property.name || '',
  ];
  for (const t of texts) {
    const bhkMatch = t.match(/(\d+)\s*BHK/i);
    if (bhkMatch) {
      const parsed = Number(bhkMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (/\b1\s*RK\b/i.test(t)) {
      return 1;
    }
  }
  return null;
}

export function propertyMatchesBhk(
  property: Property,
  preferredBhk?: PreferredBhkOption | string
): boolean {
  const cleaned = cleanAmenityKey(String(preferredBhk || ''));
  if (!cleaned || cleaned === 'any' || cleaned === 'all') return true;
  if (property.category !== 'Residential') return false;
  const bhk = extractBhkNumber(property);
  if (bhk === null) return false;
  if (cleaned === '1 bhk' || cleaned === '1') return bhk === 1;
  if (cleaned === '2 bhk' || cleaned === '2') return bhk === 2;
  if (cleaned === '3 bhk' || cleaned === '3') return bhk === 3;
  if (cleaned === '3+ bhk' || cleaned === '3+') return bhk >= 3;
  return true;
}

export function propertyMatchesFurnishing(
  property: Property,
  preferredFurnishing?: PreferredFurnishingOption | string
): boolean {
  const cleaned = cleanAmenityKey(String(preferredFurnishing || ''));
  if (!cleaned || cleaned === 'any' || cleaned === 'all') return true;
  const raw = cleanAmenityKey(property.specs?.furnishing || '');
  if (!raw) return false;
  if (cleaned === 'semi-furnished' || cleaned === 'semi furnished') {
    return raw.includes('semi');
  }
  if (cleaned === 'unfurnished') {
    return raw.includes('unfurnished');
  }
  if (cleaned === 'furnished' || cleaned === 'fully furnished') {
    return !raw.includes('semi') && !raw.includes('unfurnished') && (raw.includes('furnished') || raw.includes('plug & play'));
  }
  return true;
}

export function propertyMatchesSubType(
  property: Property,
  subType?: PropertySubType | string
): boolean {
  const cleaned = cleanAmenityKey(String(subType || ''));
  if (!cleaned || cleaned === 'all' || cleaned === 'any') return true;

  const occ = `${property.specs?.occupancyOrType || ''} ${property.name}`.toLowerCase();
  const isHouseOrVilla = /\bhouse\b/i.test(occ) || occ.includes('villa');

  if (
    cleaned === 'pg / co-living' ||
    cleaned === 'pg' ||
    cleaned === 'hostel' ||
    cleaned === 'co-living' ||
    cleaned === 'coliving' ||
    cleaned === 'co-living pg'
  ) {
    return (
      property.category === 'Student PG' ||
      occ.includes('pg') ||
      occ.includes('hostel') ||
      occ.includes('co-living') ||
      occ.includes('coliving')
    );
  }
  if (cleaned === 'apartment') {
    return property.category === 'Residential' && !isHouseOrVilla;
  }
  if (
    cleaned === 'house / villa' ||
    cleaned === 'house' ||
    cleaned === 'villa' ||
    cleaned === 'independent house' ||
    cleaned === 'villa / independent house' ||
    cleaned === 'independent villa'
  ) {
    return property.category === 'Residential' && isHouseOrVilla;
  }
  if (cleaned === 'office') {
    const hasOfficeFloor =
      occ.includes('floor') && !occ.includes('shop') && !occ.includes('retail');
    return (
      property.category === 'Commercial' &&
      (occ.includes('office') ||
        occ.includes('workstation') ||
        occ.includes('cabin') ||
        hasOfficeFloor)
    );
  }
  if (cleaned === 'coworking' || cleaned === 'co-working') {
    return (
      property.category === 'Commercial' &&
      (occ.includes('coworking') ||
        occ.includes('co-working') ||
        property.amenities.some((a) => amenityMatchesTerm(a, 'Coworking Lounge')))
    );
  }
  if (cleaned === 'shop / retail' || cleaned === 'shop' || cleaned === 'retail') {
    return (
      property.category === 'Commercial' &&
      (occ.includes('shop') || occ.includes('retail') || occ.includes('commercial unit'))
    );
  }
  return true;
}

export function propertyMatchesSearchQuery(property: Property, rawQuery: string): boolean {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return true;

  const searchableText = [
    property.name,
    property.location,
    property.locality,
    property.nearestHub,
    property.category,
    property.specs?.occupancyOrType || '',
    property.specs?.furnishing || '',
    property.transport?.nearestMetroStation || '',
  ]
    .join(' ')
    .toLowerCase();

  if (searchableText.includes(query)) {
    return true;
  }

  if (propertyMatchesLocality(property, query)) {
    return true;
  }

  // Multi-term query support (e.g. "marathalli 1 bhk" or "hsr coworking")
  const tokens = tokenizeAlphanumeric(query);
  if (tokens.length >= 2) {
    const searchableTokens = tokenizeAlphanumeric(searchableText);
    return tokens.every((tok) => {
      if (searchableText.includes(tok) || searchableTokens.includes(tok)) {
        return true;
      }
      if (tok.length >= 3 && propertyMatchesLocality(property, tok)) {
        return true;
      }
      return false;
    });
  }

  return false;
}

export function arePropertyAmenitiesUnknown(property: Property): boolean {
  if (isHistoricalDatasetProperty(property)) return true;
  if (property.specs?.historicalDataset?.amenitiesAvailable === false) return true;
  if (!Array.isArray(property.amenities)) return true;
  return false;
}

export function propertyMatchesSelectedAmenities(
  property: Property,
  selectedAmenities: string[],
  mode: AmenityMatchMode = 'all'
): boolean {
  const normalizedSelected = normalizeAmenitiesList(selectedAmenities);
  if (normalizedSelected.length === 0) return true;
  if (arePropertyAmenitiesUnknown(property)) return false;

  if (mode === 'any') {
    return normalizedSelected.some((req) =>
      property.amenities.some((propAmenity) => amenityMatchesTerm(propAmenity, req))
    );
  }

  return normalizedSelected.every((req) =>
    property.amenities.some((propAmenity) => amenityMatchesTerm(propAmenity, req))
  );
}

export function getAvailableAmenityOptions(properties: Property[]): string[] {
  const seen = new Set<string>();
  const options: string[] = [];

  const addOption = (raw: string) => {
    const canonical = normalizeAmenityName(raw);
    if (!canonical) return;
    const key = cleanAmenityKey(canonical);
    if (seen.has(key)) return;
    seen.add(key);
    options.push(canonical);
  };

  for (const preset of ALL_AVAILABLE_AMENITIES) {
    addOption(preset);
  }
  for (const prop of properties) {
    if (arePropertyAmenitiesUnknown(prop)) continue;
    for (const amenity of prop.amenities) {
      addOption(amenity);
    }
  }

  return options;
}

export function getAvailableLocalityOptions(
  properties: Property[],
  options?: { includeAllOption?: boolean }
): string[] {
  const includeAllOption = options?.includeAllOption !== false;
  const seen = new Set<string>();
  const localities: string[] = [];

  for (const prop of properties) {
    const raw = String(prop?.locality || '').trim();
    if (!raw) continue;
    const canonical = normalizeLocalityName(raw);
    if (!canonical || cleanAmenityKey(canonical) === 'all localities') continue;
    const key = cleanAmenityKey(canonical);
    if (seen.has(key)) continue;
    seen.add(key);
    localities.push(canonical);
  }

  localities.sort((a, b) => a.localeCompare(b, 'en-IN', { sensitivity: 'base' }));

  return includeAllOption ? ['All Localities', ...localities] : localities;
}

export interface MissingAmenityDiagnostic {
  amenity: string;
  missingFromCount: number;
  presentInCount: number;
  totalEvaluatedCount: number;
  missingFromAll: boolean;
}

export interface RestrictingFilterDiagnostic {
  key:
    | 'query'
    | 'locality'
    | 'category'
    | 'transactionType'
    | 'marketplaceCategory'
    | 'subType'
    | 'bhk'
    | 'furnishing'
    | 'budget'
    | 'area'
    | 'metro'
    | 'source'
    | 'amenities';
  label: string;
  currentValue: string;
  matchesWithoutFilter: number;
}

export interface SearchFilterCriteria {
  searchQuery?: string;
  selectedLocality?: string;
  selectedCategory?: PropertyCategory | 'All' | string;
  transactionType?: TransactionType | 'All';
  marketplaceCategory?: MarketplaceCategory | 'All';
  propertySubType?: PropertySubType | string;
  preferredBhk?: PreferredBhkOption | string;
  preferredFurnishing?: PreferredFurnishingOption | string;
  minBudget?: number;
  maxBudget?: number;
  minAreaSqFt?: number;
  maxAreaSqFt?: number;
  requiresMetroOnly?: boolean;
  selectedSource?: PropertySourceCategory | 'All';
  selectedAmenities?: string[];
  amenityMatchMode?: AmenityMatchMode;
  sortBy?: 'recommended' | 'rent-asc' | 'rent-desc' | 'area-asc' | 'area-desc' | 'community' | 'distance';
}

export interface SearchFilterResult {
  matchedProperties: Property[];
  baseMatchingProperties: Property[];
  determinableAmenityCount: number;
  unknownAmenityCount: number;
  normalizedSelectedAmenities: string[];
  missingAmenityDiagnostics: MissingAmenityDiagnostic[];
  restrictingFactors: RestrictingFilterDiagnostic[];
}

function runFilterPass(
  properties: Property[],
  criteria: SearchFilterCriteria
): { baseMatching: Property[]; matched: Property[]; normalizedSelectedAmenities: string[] } {
  const query = (criteria.searchQuery || '').trim();
  const locality = (criteria.selectedLocality || 'All Localities').trim();
  const rawCategory = (criteria.selectedCategory || 'All').trim();
  const normalizedSelectedCat =
    rawCategory.toLowerCase() === 'all'
      ? null
      : normalizePropertyCategory(rawCategory) || rawCategory;
  const subType = (criteria.propertySubType || 'All').trim();
  // Never apply residential BHK rules when searching Student PG or Commercial listings
  const preferredBhk =
    normalizedSelectedCat === 'Student PG' || normalizedSelectedCat === 'Commercial'
      ? 'Any'
      : (criteria.preferredBhk || 'Any').trim();
  const preferredFurnishing = (criteria.preferredFurnishing || 'Any').trim();
  const minBudget =
    Number.isFinite(criteria.minBudget) && Number(criteria.minBudget) > 0
      ? Number(criteria.minBudget)
      : 0;
  const maxBudget =
    Number.isFinite(criteria.maxBudget) && Number(criteria.maxBudget) > 0
      ? Number(criteria.maxBudget)
      : Number.POSITIVE_INFINITY;
  const minAreaSqFt =
    Number.isFinite(criteria.minAreaSqFt) && Number(criteria.minAreaSqFt) > 0
      ? Number(criteria.minAreaSqFt)
      : 0;
  const maxAreaSqFt =
    Number.isFinite(criteria.maxAreaSqFt) && Number(criteria.maxAreaSqFt) > 0
      ? Number(criteria.maxAreaSqFt)
      : Number.POSITIVE_INFINITY;
  const hasAreaFilter = minAreaSqFt > 0 || maxAreaSqFt < Number.POSITIVE_INFINITY;
  const requiresMetroOnly = Boolean(criteria.requiresMetroOnly);
  const selectedSource = criteria.selectedSource || 'All';
  const normalizedSelectedAmenities = normalizeAmenitiesList(criteria.selectedAmenities);
  const amenityMatchMode: AmenityMatchMode = criteria.amenityMatchMode === 'any' ? 'any' : 'all';

  const selectedTx = criteria.transactionType || 'All';
  const selectedMktCat = criteria.marketplaceCategory || 'All';
  const baseMatching = properties.filter((p) => {
    if (query && !propertyMatchesSearchQuery(p, query)) {
      return false;
    }

    if (locality && cleanAmenityKey(locality) !== 'all localities' && !propertyMatchesLocality(p, locality)) {
      return false;
    }

    if (selectedTx !== 'All' && resolveTransactionType(p) !== selectedTx) {
      return false;
    }

    if (selectedMktCat !== 'All' && resolveMarketplaceCategory(p) !== selectedMktCat) {
      return false;
    }

    if (normalizedSelectedCat !== null) {
      const propCat = normalizePropertyCategory(p.category) || p.category.trim();
      if (propCat.toLowerCase() !== normalizedSelectedCat.toLowerCase()) {
        return false;
      }
    }

    if (subType && cleanAmenityKey(subType) !== 'all' && !propertyMatchesSubType(p, subType)) {
      return false;
    }

    if (
      preferredBhk &&
      cleanAmenityKey(preferredBhk) !== 'any' &&
      !propertyMatchesBhk(p, preferredBhk)
    ) {
      return false;
    }

    if (
      preferredFurnishing &&
      cleanAmenityKey(preferredFurnishing) !== 'any' &&
      !propertyMatchesFurnishing(p, preferredFurnishing)
    ) {
      return false;
    }

    const effectivePrice = getEffectivePropertyAmount(p);
    if (effectivePrice < minBudget || effectivePrice > maxBudget) {
      return false;
    }

    if (hasAreaFilter) {
      const areaSqFt = Number(p.specs?.areaSqFt);
      if (!Number.isFinite(areaSqFt) || areaSqFt <= 0) {
        return false;
      }
      if (areaSqFt < minAreaSqFt || areaSqFt > maxAreaSqFt) {
        return false;
      }
    }

    if (requiresMetroOnly && !p.transport?.metroConnectivity) {
      return false;
    }

    if (
      selectedSource !== 'All' &&
      getPropertySourceInfo(p).sourceCategory !== selectedSource
    ) {
      return false;
    }

    return true;
  });

  const matched = baseMatching.filter((p) =>
    propertyMatchesSelectedAmenities(p, normalizedSelectedAmenities, amenityMatchMode)
  );

  return { baseMatching, matched, normalizedSelectedAmenities };
}

export function filterPropertiesForSearch(
  properties: Property[],
  criteria: SearchFilterCriteria
): SearchFilterResult {
  const sortBy = criteria.sortBy || 'recommended';
  const amenityMatchMode: AmenityMatchMode = criteria.amenityMatchMode === 'any' ? 'any' : 'all';

  const {
    baseMatching: baseMatchingProperties,
    matched: unsortedMatched,
    normalizedSelectedAmenities,
  } = runFilterPass(properties, criteria);

  const matched = [...unsortedMatched].sort((a, b) => {
    if (sortBy === 'rent-asc') return getEffectivePropertyAmount(a) - getEffectivePropertyAmount(b);
    if (sortBy === 'rent-desc') return getEffectivePropertyAmount(b) - getEffectivePropertyAmount(a);
    if (sortBy === 'area-asc') {
      const aArea = a.specs?.areaSqFt > 0 ? a.specs.areaSqFt : Number.POSITIVE_INFINITY;
      const bArea = b.specs?.areaSqFt > 0 ? b.specs.areaSqFt : Number.POSITIVE_INFINITY;
      return aArea - bArea;
    }
    if (sortBy === 'area-desc') {
      const aArea = a.specs?.areaSqFt > 0 ? a.specs.areaSqFt : -1;
      const bArea = b.specs?.areaSqFt > 0 ? b.specs.areaSqFt : -1;
      return bArea - aArea;
    }
    if (sortBy === 'community') return b.communityScore - a.communityScore;
    if (sortBy === 'distance') return a.distance - b.distance;
    return 0;
  });

  // Compute missing-amenity diagnostics ONLY from determinable properties
  const determinableProps = baseMatchingProperties.filter(
    (p) => !arePropertyAmenitiesUnknown(p)
  );
  const unknownAmenityCount = baseMatchingProperties.length - determinableProps.length;

  const missingAmenityDiagnostics: MissingAmenityDiagnostic[] =
    normalizedSelectedAmenities.length > 0 && determinableProps.length > 0
      ? normalizedSelectedAmenities
          .map((amenity) => {
            let presentInCount = 0;
            for (const prop of determinableProps) {
              if (prop.amenities.some((a) => amenityMatchesTerm(a, amenity))) {
                presentInCount += 1;
              }
            }
            const missingFromCount = determinableProps.length - presentInCount;
            return {
              amenity,
              missingFromCount,
              presentInCount,
              totalEvaluatedCount: determinableProps.length,
              missingFromAll: missingFromCount === determinableProps.length,
            };
          })
          .filter((diag) => diag.missingFromCount > 0)
          .sort((a, b) => b.missingFromCount - a.missingFromCount)
      : [];

  // Compute per-filter restricting diagnostics when 0 results exist
  const restrictingFactors: RestrictingFilterDiagnostic[] = [];
  if (matched.length === 0) {
    const query = (criteria.searchQuery || '').trim();
    const locality = (criteria.selectedLocality || 'All Localities').trim();
    const category = (criteria.selectedCategory || 'All').trim();
    const subType = (criteria.propertySubType || 'All').trim();
    const bhk = (criteria.preferredBhk || 'Any').trim();
    const furnishing = (criteria.preferredFurnishing || 'Any').trim();
    const hasMaxBudget =
      Number.isFinite(criteria.maxBudget) &&
      Number(criteria.maxBudget) > 0 &&
      Number(criteria.maxBudget) < Number.POSITIVE_INFINITY;
    const hasMinBudget = Number.isFinite(criteria.minBudget) && Number(criteria.minBudget) > 0;
    const hasMaxArea =
      Number.isFinite(criteria.maxAreaSqFt) &&
      Number(criteria.maxAreaSqFt) > 0 &&
      Number(criteria.maxAreaSqFt) < Number.POSITIVE_INFINITY;
    const hasMinArea = Number.isFinite(criteria.minAreaSqFt) && Number(criteria.minAreaSqFt) > 0;

    const checks: Array<{
      active: boolean;
      key: RestrictingFilterDiagnostic['key'];
      label: string;
      currentValue: string;
      relaxed: SearchFilterCriteria;
    }> = [
      {
        active: Boolean(query),
        key: 'query',
        label: 'Search Query',
        currentValue: `"${query}"`,
        relaxed: { ...criteria, searchQuery: '' },
      },
      {
        active: Boolean(locality && cleanAmenityKey(locality) !== 'all localities'),
        key: 'locality',
        label: 'Locality',
        currentValue: locality,
        relaxed: { ...criteria, selectedLocality: 'All Localities' },
      },
      {
        active: Boolean(category && cleanAmenityKey(category) !== 'all'),
        key: 'category',
        label: 'Category',
        currentValue: category,
        relaxed: { ...criteria, selectedCategory: 'All' },
      },
      {
        active: Boolean(criteria.transactionType && criteria.transactionType !== 'All'),
        key: 'transactionType',
        label: 'Transaction Type',
        currentValue: String(criteria.transactionType || ''),
        relaxed: { ...criteria, transactionType: 'All' },
      },
      {
        active: Boolean(criteria.marketplaceCategory && criteria.marketplaceCategory !== 'All'),
        key: 'marketplaceCategory',
        label: 'Marketplace Category',
        currentValue: String(criteria.marketplaceCategory || ''),
        relaxed: { ...criteria, marketplaceCategory: 'All' },
      },
      {
        active: Boolean(subType && cleanAmenityKey(subType) !== 'all'),
        key: 'subType',
        label: 'Property Sub-Type',
        currentValue: subType,
        relaxed: { ...criteria, propertySubType: 'All' },
      },
      {
        active: Boolean(
          bhk &&
            cleanAmenityKey(bhk) !== 'any' &&
            cleanAmenityKey(category) !== 'student pg' &&
            cleanAmenityKey(category) !== 'commercial'
        ),
        key: 'bhk',
        label: 'BHK Configuration',
        currentValue: bhk,
        relaxed: { ...criteria, preferredBhk: 'Any' },
      },
      {
        active: Boolean(furnishing && cleanAmenityKey(furnishing) !== 'any'),
        key: 'furnishing',
        label: 'Furnishing',
        currentValue: furnishing,
        relaxed: { ...criteria, preferredFurnishing: 'Any' },
      },
      {
        active: hasMaxBudget || hasMinBudget,
        key: 'budget',
        label: 'Rent Range',
        currentValue:
          hasMinBudget && hasMaxBudget
            ? `₹${Number(criteria.minBudget).toLocaleString('en-IN')} – ₹${Number(criteria.maxBudget).toLocaleString('en-IN')}`
            : hasMaxBudget
              ? `≤ ₹${Number(criteria.maxBudget).toLocaleString('en-IN')}`
              : `≥ ₹${Number(criteria.minBudget).toLocaleString('en-IN')}`,
        relaxed: { ...criteria, minBudget: 0, maxBudget: Number.POSITIVE_INFINITY },
      },
      {
        active: hasMaxArea || hasMinArea,
        key: 'area',
        label: 'Area Range',
        currentValue:
          hasMinArea && hasMaxArea
            ? `${Number(criteria.minAreaSqFt).toLocaleString('en-IN')}–${Number(criteria.maxAreaSqFt).toLocaleString('en-IN')} sq.ft`
            : hasMaxArea
              ? `≤ ${Number(criteria.maxAreaSqFt).toLocaleString('en-IN')} sq.ft`
              : `≥ ${Number(criteria.minAreaSqFt).toLocaleString('en-IN')} sq.ft`,
        relaxed: { ...criteria, minAreaSqFt: 0, maxAreaSqFt: Number.POSITIVE_INFINITY },
      },
      {
        active: Boolean(criteria.requiresMetroOnly),
        key: 'metro',
        label: 'Metro Corridor Only',
        currentValue: 'Enabled',
        relaxed: { ...criteria, requiresMetroOnly: false },
      },
      {
        active: Boolean(criteria.selectedSource && criteria.selectedSource !== 'All'),
        key: 'source',
        label: 'Data Source',
        currentValue: String(criteria.selectedSource || ''),
        relaxed: { ...criteria, selectedSource: 'All' },
      },
      {
        active: normalizedSelectedAmenities.length > 0,
        key: 'amenities',
        label: `Amenities (${amenityMatchMode === 'all' ? 'Match All' : 'Match Any'})`,
        currentValue: normalizedSelectedAmenities.join(', '),
        relaxed: { ...criteria, selectedAmenities: [] },
      },
    ];

    for (const check of checks) {
      if (!check.active) continue;
      const withoutThis = runFilterPass(properties, check.relaxed).matched.length;
      restrictingFactors.push({
        key: check.key,
        label: check.label,
        currentValue: check.currentValue,
        matchesWithoutFilter: withoutThis,
      });
    }
  }

  return {
    matchedProperties: matched,
    baseMatchingProperties,
    determinableAmenityCount: determinableProps.length,
    unknownAmenityCount,
    normalizedSelectedAmenities,
    missingAmenityDiagnostics,
    restrictingFactors,
  };
}
