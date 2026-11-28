/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Property } from '../types/property.ts';

export const DEFAULT_SOURCE_CSV_RELATIVE = path.join(
  'public',
  'assets',
  'aistudio',
  'House_Rent_Dataset_347368b0.csv'
);

export const DEFAULT_CLEANED_CSV_RELATIVE = path.join(
  'data',
  'bengaluru_house_rent_cleaned.csv'
);

export const EXPECTED_CSV_COLUMNS = [
  'Posted On',
  'BHK',
  'Rent',
  'Size',
  'Floor',
  'Area Type',
  'Area Locality',
  'City',
  'Furnishing Status',
  'Tenant Preferred',
  'Bathroom',
  'Point of Contact',
] as const;

export interface BengaluruRentRow {
  postedOn: string;
  bhk: number;
  rent: number;
  size: number;
  floor: string;
  areaType: string;
  areaLocality: string;
  city: string;
  furnishingStatus: 'Furnished' | 'Semi-Furnished' | 'Unfurnished';
  tenantPreferred: string;
  bathroom: number;
  pointOfContact: string;
}

export interface CleaningRemovalBreakdown {
  exactDuplicates: number;
  normalizedDuplicates: number;
  invalidDateOrStructure: number;
  invalidRentOrOutlier: number;
  invalidSize: number;
  invalidBhkOrBathroom: number;
  invalidLocality: number;
  totalRemoved: number;
}

export interface BengaluruDatasetSummary {
  sourceCsvPath: string;
  cleanedCsvPath: string;
  totalOriginalRecords: number;
  cityBreakdown: Record<string, number>;
  excludedOtherCityRecords: number;
  totalBengaluruRecordsFound: number;
  removalBreakdown: CleaningRemovalBreakdown;
  removedReasonsSample: Array<{ rowNumber: number; reason: string; preview: string }>;
  finalBengaluruRecords: number;
  availableColumns: string[];
  missingValuesInCsvByColumn: Record<string, number>;
  unavailableDomainFieldsKeptUnknown: string[];
  postedOnRange: { earliest: string; latest: string };
  rentStats: { min: number; median: number; max: number };
  sizeStatsSqFt: { min: number; median: number; max: number };
  bhkDistribution: Record<string, number>;
  uniqueLocalitiesCount: number;
  previewRecords: BengaluruRentRow[];
}

export function resolveSafeWorkspacePath(relativeOrAbs: string): string {
  const workspaceRoot = path.resolve(process.cwd());
  const resolved = path.resolve(workspaceRoot, relativeOrAbs);
  const rel = path.relative(workspaceRoot, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path escapes workspace root: ${relativeOrAbs}`);
  }
  return resolved;
}

export function parseCsvRfc4180(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeBengaluruCsv(rows: BengaluruRentRow[]): string {
  const lines: string[] = [EXPECTED_CSV_COLUMNS.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.postedOn,
        r.bhk,
        r.rent,
        r.size,
        r.floor,
        r.areaType,
        r.areaLocality,
        r.city,
        r.furnishingStatus,
        r.tenantPreferred,
        r.bathroom,
        r.pointOfContact,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}

function normalizeText(value: string | undefined): string {
  return (value || '').trim().replace(/\s+/g, ' ');
}

function normalizeLocality(value: string | undefined): string {
  return normalizeText(value)
    .replace(/[,;.\s]+$/g, '')
    .replace(/\s*,\s*/g, ', ');
}

function isMissingValue(value: string | undefined): boolean {
  const trimmed = normalizeText(value);
  return !trimmed || /^(na|n\/a|null|none|unknown|-)$/i.test(trimmed);
}

function normalizeFurnishing(raw: string): BengaluruRentRow['furnishingStatus'] | null {
  const cleaned = normalizeText(raw).toLowerCase();
  if (cleaned === 'furnished') return 'Furnished';
  if (cleaned === 'semi-furnished') return 'Semi-Furnished';
  if (cleaned === 'unfurnished') return 'Unfurnished';
  return null;
}

function medianOf(sortedNumbers: number[]): number {
  if (sortedNumbers.length === 0) return 0;
  const mid = Math.floor(sortedNumbers.length / 2);
  if (sortedNumbers.length % 2 === 1) {
    return sortedNumbers[mid];
  }
  return Math.round((sortedNumbers[mid - 1] + sortedNumbers[mid]) / 2);
}

export interface ProcessBengaluruDatasetResult {
  cleanedRows: BengaluruRentRow[];
  summary: BengaluruDatasetSummary;
}

export function processBengaluruDataset(options?: {
  sourceCsvPath?: string;
  cleanedCsvPath?: string;
  writeCleanedCsv?: boolean;
}): ProcessBengaluruDatasetResult {
  const sourcePath = resolveSafeWorkspacePath(
    options?.sourceCsvPath || DEFAULT_SOURCE_CSV_RELATIVE
  );
  const cleanedPath = resolveSafeWorkspacePath(
    options?.cleanedCsvPath || DEFAULT_CLEANED_CSV_RELATIVE
  );

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source CSV file not found at ${sourcePath}`);
  }

  const rawText = fs.readFileSync(sourcePath, 'utf8');
  const parsed = parseCsvRfc4180(rawText);
  if (parsed.length < 2) {
    throw new Error('Source CSV has no header or data rows.');
  }

  const headers = parsed[0].map((h) => normalizeText(h));
  const dataRows = parsed
    .slice(1)
    .filter((r) => r.some((cell) => normalizeText(cell) !== ''));

  const cityIdx = headers.indexOf('City');
  if (cityIdx === -1) {
    throw new Error('Source CSV is missing required "City" column.');
  }

  const cityBreakdown: Record<string, number> = {};
  const bengaluruRawRows: Array<{ rowNumber: number; cells: string[] }> = [];

  dataRows.forEach((cells, index) => {
    const cityLabel = normalizeText(cells[cityIdx]) || 'Unknown';
    cityBreakdown[cityLabel] = (cityBreakdown[cityLabel] || 0) + 1;

    const normalizedCity = cityLabel.toLowerCase();
    if (normalizedCity === 'bangalore' || normalizedCity === 'bengaluru') {
      bengaluruRawRows.push({ rowNumber: index + 2, cells });
    }
  });

  const missingValuesInCsvByColumn: Record<string, number> = {};
  for (const col of headers) {
    missingValuesInCsvByColumn[col] = 0;
  }
  for (const { cells } of bengaluruRawRows) {
    headers.forEach((col, colIdx) => {
      if (isMissingValue(cells[colIdx])) {
        missingValuesInCsvByColumn[col] += 1;
      }
    });
  }

  const removalBreakdown: CleaningRemovalBreakdown = {
    exactDuplicates: 0,
    normalizedDuplicates: 0,
    invalidDateOrStructure: 0,
    invalidRentOrOutlier: 0,
    invalidSize: 0,
    invalidBhkOrBathroom: 0,
    invalidLocality: 0,
    totalRemoved: 0,
  };

  const removedReasonsSample: Array<{
    rowNumber: number;
    reason: string;
    preview: string;
  }> = [];

  const exactSeen = new Set<string>();
  const normalizedSeen = new Set<string>();
  const cleanedRows: BengaluruRentRow[] = [];

  for (const { rowNumber, cells } of bengaluruRawRows) {
    if (cells.length !== EXPECTED_CSV_COLUMNS.length) {
      removalBreakdown.invalidDateOrStructure += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: `Unexpected column count (${cells.length})`,
        preview: cells.join(', '),
      });
      continue;
    }

    const postedOn = normalizeText(cells[0]);
    const bhk = Number(normalizeText(cells[1]));
    const rent = Number(normalizeText(cells[2]));
    const size = Number(normalizeText(cells[3]));
    const floor = normalizeText(cells[4]);
    const areaType = normalizeText(cells[5]);
    const areaLocality = normalizeLocality(cells[6]);
    const city = normalizeText(cells[7]);
    const furnishingStatus = normalizeFurnishing(cells[8]);
    const tenantPreferred = normalizeText(cells[9]);
    const bathroom = Number(normalizeText(cells[10]));
    const pointOfContact = normalizeText(cells[11]);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(postedOn) || !floor || !areaType || !furnishingStatus || !tenantPreferred || !pointOfContact) {
      removalBreakdown.invalidDateOrStructure += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: 'Invalid Posted On date or required categorical field',
        preview: `${postedOn} | ${areaLocality} | ₹${cells[2]}`,
      });
      continue;
    }

    if (!Number.isInteger(bhk) || bhk <= 0 || bhk > 15 || !Number.isInteger(bathroom) || bathroom <= 0 || bathroom > 15) {
      removalBreakdown.invalidBhkOrBathroom += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: `Invalid BHK (${cells[1]}) or Bathroom (${cells[10]})`,
        preview: `${postedOn} | ${areaLocality} | BHK=${cells[1]} Bath=${cells[10]}`,
      });
      continue;
    }

    // Monthly rent sanity check: exclude <= 0, < 1000 INR/month, or extreme corrupt outliers > 500,000 INR/month (e.g., 3,500,000 typo)
    if (!Number.isFinite(rent) || rent < 1000 || rent > 500_000) {
      removalBreakdown.invalidRentOrOutlier += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: `Anomalous/invalid monthly rent (₹${rent.toLocaleString('en-IN')})`,
        preview: `${postedOn} | ${bhk} BHK | ${areaLocality} | Rent=₹${rent} | Size=${size} sq.ft`,
      });
      continue;
    }

    // Area sanity check: exclude <= 0 or physically implausible < 120 sq.ft typos (e.g., 50 sq.ft 1BHK, 110 sq.ft 2BHK)
    if (!Number.isFinite(size) || size < 120 || size > 25_000) {
      removalBreakdown.invalidSize += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: `Implausible area size (${size} sq.ft < 120 sq.ft minimum)`,
        preview: `${postedOn} | ${bhk} BHK | ${areaLocality} | Rent=₹${rent} | Size=${size} sq.ft`,
      });
      continue;
    }

    if (!areaLocality || areaLocality.length < 2) {
      removalBreakdown.invalidLocality += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: 'Missing or invalid Area Locality',
        preview: `${postedOn} | ${bhk} BHK | Rent=₹${rent}`,
      });
      continue;
    }

    const exactKey = cells.map((c) => c.trim()).join('|');
    if (exactSeen.has(exactKey)) {
      removalBreakdown.exactDuplicates += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: 'Exact duplicate row',
        preview: `${postedOn} | ${bhk} BHK | ${areaLocality} | ₹${rent}`,
      });
      continue;
    }
    exactSeen.add(exactKey);

    const normalizedKey = [
      postedOn,
      bhk,
      Math.round(rent),
      Math.round(size),
      floor.toLowerCase(),
      areaType.toLowerCase(),
      areaLocality.toLowerCase(),
      city.toLowerCase(),
      furnishingStatus.toLowerCase(),
      tenantPreferred.toLowerCase(),
      bathroom,
      pointOfContact.toLowerCase(),
    ].join('|');

    if (normalizedSeen.has(normalizedKey)) {
      removalBreakdown.normalizedDuplicates += 1;
      removalBreakdown.totalRemoved += 1;
      removedReasonsSample.push({
        rowNumber,
        reason: `Case/whitespace duplicate listing (${areaLocality})`,
        preview: `${postedOn} | ${bhk} BHK | ${areaLocality} | Rent=₹${rent} | Size=${size} sq.ft`,
      });
      continue;
    }
    normalizedSeen.add(normalizedKey);

    cleanedRows.push({
      postedOn,
      bhk,
      rent: Math.round(rent),
      size: Math.round(size),
      floor,
      areaType,
      areaLocality,
      city,
      furnishingStatus,
      tenantPreferred,
      bathroom,
      pointOfContact,
    });
  }

  if (options?.writeCleanedCsv !== false) {
    fs.mkdirSync(path.dirname(cleanedPath), { recursive: true });
    const tmpPath = `${cleanedPath}.tmp`;
    fs.writeFileSync(tmpPath, serializeBengaluruCsv(cleanedRows), 'utf8');
    fs.renameSync(tmpPath, cleanedPath);
  }

  const dates = cleanedRows.map((r) => r.postedOn).sort();
  const rents = cleanedRows.map((r) => r.rent).sort((a, b) => a - b);
  const sizes = cleanedRows.map((r) => r.size).sort((a, b) => a - b);
  const bhkDistribution: Record<string, number> = {};
  const uniqueLocalities = new Set<string>();

  for (const r of cleanedRows) {
    const key = `${r.bhk} BHK`;
    bhkDistribution[key] = (bhkDistribution[key] || 0) + 1;
    uniqueLocalities.add(r.areaLocality.toLowerCase());
  }

  const summary: BengaluruDatasetSummary = {
    sourceCsvPath: path.relative(process.cwd(), sourcePath),
    cleanedCsvPath: path.relative(process.cwd(), cleanedPath),
    totalOriginalRecords: dataRows.length,
    cityBreakdown,
    excludedOtherCityRecords: dataRows.length - bengaluruRawRows.length,
    totalBengaluruRecordsFound: bengaluruRawRows.length,
    removalBreakdown,
    removedReasonsSample,
    finalBengaluruRecords: cleanedRows.length,
    availableColumns: headers,
    missingValuesInCsvByColumn,
    unavailableDomainFieldsKeptUnknown: [
      'latitude / longitude GPS coordinates (stored as non-invented [0, 0] DB sentinel + coordinatesAvailable: false)',
      'communityScore / communityBreakdown (stored as 0 placeholder to satisfy NOT NULL CHECK + communityDataStatus: "unknown")',
      'security deposit (0 placeholder + depositAvailable: false)',
      'distance to hub & nearestHub ("Unknown (Historical Dataset)")',
      'transit / metro distance & station ("Unknown (Not Provided in Dataset)" + transportDataStatus: "unknown")',
      'amenities (empty array [] + amenitiesAvailable: false)',
      'owner_id / owner details (null)',
      'property images (empty string "" + imageAvailable: false; zero rows inserted into property_images)',
    ],
    postedOnRange: {
      earliest: dates[0] || '',
      latest: dates[dates.length - 1] || '',
    },
    rentStats: {
      min: rents[0] || 0,
      median: medianOf(rents),
      max: rents[rents.length - 1] || 0,
    },
    sizeStatsSqFt: {
      min: sizes[0] || 0,
      median: medianOf(sizes),
      max: sizes[sizes.length - 1] || 0,
    },
    bhkDistribution,
    uniqueLocalitiesCount: uniqueLocalities.size,
    previewRecords: cleanedRows.slice(0, 10),
  };

  return { cleanedRows, summary };
}

export function buildHistoricalPropertyId(row: BengaluruRentRow): string {
  const canonical = [
    row.postedOn,
    row.bhk,
    row.rent,
    row.size,
    row.floor,
    row.areaType,
    row.areaLocality,
    row.city,
    row.furnishingStatus,
    row.tenantPreferred,
    row.bathroom,
    row.pointOfContact,
  ].join('|');
  const digest = crypto
    .createHash('sha256')
    .update(canonical)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `HIST-BLR-${digest}`;
}

export function mapBengaluruCsvRowToProperty(
  row: BengaluruRentRow,
  sourceFileName = 'House_Rent_Dataset_347368b0.csv'
): Property {
  const id = buildHistoricalPropertyId(row);
  const datasetTimestamp = `${row.postedOn}T00:00:00.000Z`;
  const furnishingMapped: Property['specs']['furnishing'] =
    row.furnishingStatus === 'Furnished'
      ? 'Fully Furnished'
      : row.furnishingStatus === 'Semi-Furnished'
        ? 'Semi-Furnished'
        : 'Unfurnished';

  return {
    id,
    ownerId: null,
    name: `${row.bhk} BHK Historical Listing — ${row.areaLocality}`,
    category: 'Residential',
    location: `${row.areaLocality}, Bengaluru`,
    locality: row.areaLocality,
    rent: row.rent,
    deposit: 0,
    distance: 0,
    nearestHub: 'Unknown (Historical Dataset)',
    amenities: [],
    transport: {
      metroConnectivity: false,
      nearestMetroStation: 'Unknown (Not Provided in Dataset)',
      distanceToMetroKm: 0,
      busStopProximity: 'Unknown (Not Provided in Dataset)',
      cabsAvailability: 'Moderate',
      transportDataStatus: 'unknown',
    },
    communityScore: 0,
    communityBreakdown: {
      safetyAndLighting: 0,
      walkabilityAndTransit: 0,
      socialAndDining: 0,
      civicInfrastructure: 0,
      noiseAndCleanliness: 0,
      status: 'unknown',
    },
    verificationStatus: 'Academic Dataset',
    approvalStatus: 'pending',
    isPublished: false,
    isPrivate: false,
    dataSourceType: 'aggregate',
    isSample: false,
    sourceDetails: {
      sourceCategory: 'historical_dataset',
      sourceName: 'House Rent Prediction Dataset (Bengaluru Subset CSV)',
      submitterType: 'historical_dataset',
      referenceOrReraId: id,
      datasetDate: row.postedOn,
      communityDataStatus: 'unknown',
      verificationNotes:
        'Historical dataset listing (not currently available or verified). Unavailable coordinates, deposit, transit, amenities, owner details, images, and community metrics remain unknown.',
      lastUpdatedAt: datasetTimestamp,
    },
    coordinates: [0, 0],
    imageUrl: '',
    description: `Historical Bengaluru rental record (Posted ${row.postedOn}): ${row.bhk} BHK, ${row.size} sq.ft (${row.areaType}), Floor: ${row.floor}, ${row.furnishingStatus}, ${row.bathroom} bathroom(s), Tenant Preferred: ${row.tenantPreferred}, Contact: ${row.pointOfContact}. Coordinates, community livability scores, deposit, transit, amenities, owner details, and images were unavailable in the source CSV and are kept unknown. Historical reference only — not a verified or currently available listing.`,
    specs: {
      areaSqFt: row.size,
      occupancyOrType: `${row.bhk} BHK (${row.areaType})`,
      furnishing: furnishingMapped,
      historicalDataset: {
        isHistorical: true,
        availabilityStatus: 'historical_not_available',
        sourceFile: sourceFileName,
        datasetCity: row.city,
        postedOn: row.postedOn,
        bhk: row.bhk,
        sizeSqFt: row.size,
        floor: row.floor,
        areaType: row.areaType,
        areaLocality: row.areaLocality,
        furnishingStatus: row.furnishingStatus,
        tenantPreferred: row.tenantPreferred,
        bathrooms: row.bathroom,
        pointOfContact: row.pointOfContact,
        coordinatesAvailable: false,
        communityDataStatus: 'unknown',
        amenitiesAvailable: false,
        depositAvailable: false,
        imageAvailable: false,
      },
    },
    createdAt: datasetTimestamp,
    updatedAt: datasetTimestamp,
    isCustomAdded: false,
  };
}
