import type { HistoricalRentalRecord } from './storage.ts';

export function normalizeHistoricalLocalityKey(locality: string): string {
  return String(locality || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function pickCanonicalLocalityLabel(variantCounts: Map<string, number>): string {
  const variants = Array.from(variantCounts.entries());
  if (variants.length === 0) return 'Unknown';

  variants.sort((a, b) => {
    const aStartsUpper = /^[A-Z]/.test(a[0].trim()) ? 1 : 0;
    const bStartsUpper = /^[A-Z]/.test(b[0].trim()) ? 1 : 0;
    if (aStartsUpper !== bStartsUpper) return bStartsUpper - aStartsUpper;
    if (a[1] !== b[1]) return b[1] - a[1];
    return a[0].localeCompare(b[0]);
  });

  return variants[0][0].trim();
}

export function computeMedian(sortedValues: number[]): number {
  if (sortedValues.length === 0) return 0;
  const mid = Math.floor(sortedValues.length / 2);
  if (sortedValues.length % 2 === 1) return sortedValues[mid];
  return Math.round((sortedValues[mid - 1] + sortedValues[mid]) / 2);
}

export function buildHistoricalLocalityOptions(
  records: HistoricalRentalRecord[]
): Array<[string, number]> {
  const groups = new Map<
    string,
    { variants: Map<string, number>; totalCount: number }
  >();

  for (const r of records) {
    const key = normalizeHistoricalLocalityKey(r.locality);
    if (!key) continue;
    let entry = groups.get(key);
    if (!entry) {
      entry = { variants: new Map<string, number>(), totalCount: 0 };
      groups.set(key, entry);
    }
    const rawLabel = String(r.locality || '').trim() || 'Unknown';
    entry.variants.set(rawLabel, (entry.variants.get(rawLabel) || 0) + 1);
    entry.totalCount += 1;
  }

  return Array.from(groups.values())
    .map((entry): [string, number] => [
      pickCanonicalLocalityLabel(entry.variants),
      entry.totalCount,
    ])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

export interface HistoricalFilterState {
  selectedLocality: string;
  selectedBhk: string;
  selectedFurnishing: string;
  minRentInput: string;
  maxRentInput: string;
}

export function filterHistoricalRecords(
  records: HistoricalRentalRecord[],
  filters: HistoricalFilterState
): HistoricalRentalRecord[] {
  const minRent = filters.minRentInput.trim() !== '' ? Number(filters.minRentInput) : null;
  const maxRent = filters.maxRentInput.trim() !== '' ? Number(filters.maxRentInput) : null;
  const targetLocalityKey =
    filters.selectedLocality !== 'All Localities'
      ? normalizeHistoricalLocalityKey(filters.selectedLocality)
      : '';

  return records.filter((r) => {
    if (targetLocalityKey && normalizeHistoricalLocalityKey(r.locality) !== targetLocalityKey) {
      return false;
    }
    if (filters.selectedBhk !== 'All' && r.bhk !== Number(filters.selectedBhk)) {
      return false;
    }
    if (
      filters.selectedFurnishing !== 'All' &&
      r.furnishingStatus !== filters.selectedFurnishing
    ) {
      return false;
    }
    if (minRent !== null && Number.isFinite(minRent) && r.rent < minRent) {
      return false;
    }
    if (maxRent !== null && Number.isFinite(maxRent) && r.rent > maxRent) {
      return false;
    }
    return true;
  });
}

export function computeHistoricalMetrics(filteredRecords: HistoricalRentalRecord[]) {
  const count = filteredRecords.length;
  if (count === 0) {
    return {
      count: 0,
      avgRent: 0,
      medianRent: 0,
      minRent: 0,
      maxRent: 0,
      earliestDate: '',
      latestDate: '',
      uniqueLocalities: 0,
    };
  }

  const sortedRents = filteredRecords.map((r) => r.rent).sort((a, b) => a - b);
  const totalRent = sortedRents.reduce((sum, val) => sum + val, 0);
  const dates = filteredRecords
    .map((r) => r.postedOn)
    .filter(Boolean)
    .sort();
  const locSet = new Set(
    filteredRecords.map((r) => normalizeHistoricalLocalityKey(r.locality)).filter(Boolean)
  );

  return {
    count,
    avgRent: Math.round(totalRent / count),
    medianRent: computeMedian(sortedRents),
    minRent: sortedRents[0],
    maxRent: sortedRents[sortedRents.length - 1],
    earliestDate: dates[0] || '',
    latestDate: dates[dates.length - 1] || '',
    uniqueLocalities: locSet.size,
  };
}

export function buildHistoricalLocalityBreakdown(filteredRecords: HistoricalRentalRecord[]) {
  const groups = new Map<
    string,
    { variants: Map<string, number>; list: HistoricalRentalRecord[] }
  >();

  for (const r of filteredRecords) {
    const key = normalizeHistoricalLocalityKey(r.locality);
    if (!key) continue;
    let entry = groups.get(key);
    if (!entry) {
      entry = { variants: new Map<string, number>(), list: [] };
      groups.set(key, entry);
    }
    const rawLabel = String(r.locality || '').trim() || 'Unknown';
    entry.variants.set(rawLabel, (entry.variants.get(rawLabel) || 0) + 1);
    entry.list.push(r);
  }

  return Array.from(groups.values())
    .map(({ variants, list }) => {
      const rents = list.map((x) => x.rent).sort((a, b) => a - b);
      const sizes = list.map((x) => x.sizeSqFt).sort((a, b) => a - b);
      const avgRent = Math.round(rents.reduce((s, v) => s + v, 0) / list.length);
      return {
        locality: pickCanonicalLocalityLabel(variants),
        count: list.length,
        medianRent: computeMedian(rents),
        avgRent,
        minRent: rents[0],
        maxRent: rents[rents.length - 1],
        medianSize: computeMedian(sizes),
      };
    })
    .sort((a, b) => b.count - a.count || b.medianRent - a.medianRent);
}
