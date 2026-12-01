import React, { useState, useMemo, useEffect } from 'react';
import {
  PreferredBhkOption,
  PreferredFurnishingOption,
  Property,
  PropertyCategory,
  PropertySourceCategory,
} from '../types/property';
import { PropertyCard } from '../components/common/PropertyCard';
import {
  getDatasetCounts,
  SOURCE_CATEGORY_LABELS,
} from '../utils/propertySource';
import {
  AmenityMatchMode,
  amenityMatchesTerm,
  arePropertyAmenitiesUnknown,
  filterPropertiesForSearch,
  getAvailableAmenityOptions,
  getAvailableLocalityOptions,
  normalizeAmenityName,
  PROPERTY_SUB_TYPES,
  PropertySubType,
  RestrictingFilterDiagnostic,
} from '../utils/amenities';
import {
  Search,
  RotateCcw,
  SlidersHorizontal,
  Train,
  AlertCircle,
  X,
} from 'lucide-react';

interface SearchPageProps {
  properties: Property[];
  onSelectProperty: (prop: Property) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  initialLocality?: string;
  onClearLocalityPreset?: () => void;
  initialCategory?: PropertyCategory | 'All';
  onClearCategoryPreset?: () => void;
}

const BHK_OPTIONS: PreferredBhkOption[] = ['Any', '1 BHK', '2 BHK', '3 BHK', '3+ BHK'];
const FURNISHING_OPTIONS: PreferredFurnishingOption[] = [
  'Any',
  'Furnished',
  'Semi-Furnished',
  'Unfurnished',
];

export const SearchPage: React.FC<SearchPageProps> = ({
  properties,
  onSelectProperty,
  compareIds,
  onToggleCompare,
  initialLocality,
  onClearLocalityPreset,
  initialCategory,
  onClearCategoryPreset,
}) => {
  const maxRentBound = useMemo(() => {
    const highest = properties.reduce((max, p) => Math.max(max, Number(p.rent) || 0), 0);
    return Math.max(200000, Math.ceil(highest / 5000) * 5000);
  }, [properties]);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocality, setSelectedLocality] = useState(initialLocality || 'All Localities');
  const [selectedCategory, setSelectedCategory] = useState<PropertyCategory | 'All'>(
    initialCategory || 'All'
  );
  const [propertySubType, setPropertySubType] = useState<PropertySubType>('All');
  const [preferredBhk, setPreferredBhk] = useState<PreferredBhkOption>('Any');
  const [preferredFurnishing, setPreferredFurnishing] =
    useState<PreferredFurnishingOption>('Any');
  const [maxBudget, setMaxBudget] = useState(maxRentBound);
  const [minBudget, setMinBudget] = useState(0);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [amenityMatchMode, setAmenityMatchMode] = useState<AmenityMatchMode>('all');
  const [requiresMetroOnly, setRequiresMetroOnly] = useState(false);
  const [selectedSource, setSelectedSource] = useState<PropertySourceCategory | 'All'>('All');
  const [sortBy, setSortBy] = useState<
    'recommended' | 'rent-asc' | 'rent-desc' | 'community' | 'distance'
  >('recommended');

  useEffect(() => {
    setSelectedLocality(initialLocality || 'All Localities');
  }, [initialLocality]);

  useEffect(() => {
    setSelectedCategory(initialCategory || 'All');
    if (initialCategory === 'Commercial' || initialCategory === 'Student PG') {
      setPreferredBhk('Any');
    }
    setPropertySubType('All');
  }, [initialCategory]);

  const handleCategoryChange = (cat: PropertyCategory | 'All') => {
    setSelectedCategory(cat);
    // Keep BHK & sub-type aligned with the selected category to prevent accidental empty cross-category traps
    if (cat === 'Commercial' || cat === 'Student PG') {
      setPreferredBhk('Any');
    }
    if (cat === 'Student PG' && !['All', 'PG / Co-Living'].includes(propertySubType)) {
      setPropertySubType('All');
    } else if (
      cat === 'Residential' &&
      !['All', 'Apartment', 'House / Villa'].includes(propertySubType)
    ) {
      setPropertySubType('All');
    } else if (
      cat === 'Commercial' &&
      !['All', 'Office', 'Coworking', 'Shop / Retail'].includes(propertySubType)
    ) {
      setPropertySubType('All');
    }
  };

  const availableAmenities = useMemo(
    () => getAvailableAmenityOptions(properties),
    [properties]
  );

  const availableLocalities = useMemo(
    () => getAvailableLocalityOptions(properties),
    [properties]
  );

  // Toggle amenity selection using canonical names
  const handleToggleAmenity = (amenity: string) => {
    const canonical = normalizeAmenityName(amenity);
    setSelectedAmenities((prev) =>
      prev.includes(canonical) ? prev.filter((a) => a !== canonical) : [...prev, canonical]
    );
  };

  // Reset all filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedLocality('All Localities');
    onClearLocalityPreset?.();
    setSelectedCategory('All');
    onClearCategoryPreset?.();
    setPropertySubType('All');
    setPreferredBhk('Any');
    setPreferredFurnishing('Any');
    setMaxBudget(maxRentBound);
    setMinBudget(0);
    setSelectedAmenities([]);
    setAmenityMatchMode('all');
    setRequiresMetroOnly(false);
    setSelectedSource('All');
    setSortBy('recommended');
  };

  const searchResult = useMemo(
    () =>
      filterPropertiesForSearch(properties, {
        searchQuery,
        selectedLocality,
        selectedCategory,
        propertySubType,
        preferredBhk,
        preferredFurnishing,
        minBudget,
        maxBudget,
        requiresMetroOnly,
        selectedSource,
        selectedAmenities,
        amenityMatchMode,
        sortBy,
      }),
    [
      properties,
      searchQuery,
      selectedLocality,
      selectedCategory,
      propertySubType,
      preferredBhk,
      preferredFurnishing,
      minBudget,
      maxBudget,
      requiresMetroOnly,
      selectedSource,
      selectedAmenities,
      amenityMatchMode,
      sortBy,
    ]
  );

  const filteredProperties = searchResult.matchedProperties;

  const amenityPresenceCounts = useMemo(() => {
    const pool =
      searchResult.baseMatchingProperties.length > 0
        ? searchResult.baseMatchingProperties
        : properties;
    const map = new Map<string, number>();
    for (const amenity of availableAmenities) {
      let count = 0;
      for (const prop of pool) {
        if (arePropertyAmenitiesUnknown(prop)) continue;
        if (prop.amenities.some((a) => amenityMatchesTerm(a, amenity))) {
          count += 1;
        }
      }
      map.set(amenity, count);
    }
    return map;
  }, [availableAmenities, searchResult.baseMatchingProperties, properties]);

  const datasetCounts = useMemo(
    () => getDatasetCounts(filteredProperties),
    [filteredProperties]
  );

  const subTypeOptions = useMemo(() => {
    if (selectedCategory === 'Student PG') {
      return PROPERTY_SUB_TYPES.filter((t) => t === 'All' || t === 'PG / Co-Living');
    }
    if (selectedCategory === 'Residential') {
      return PROPERTY_SUB_TYPES.filter(
        (t) => t === 'All' || t === 'Apartment' || t === 'House / Villa'
      );
    }
    if (selectedCategory === 'Commercial') {
      return PROPERTY_SUB_TYPES.filter(
        (t) => t === 'All' || t === 'Office' || t === 'Coworking' || t === 'Shop / Retail'
      );
    }
    return PROPERTY_SUB_TYPES;
  }, [selectedCategory]);

  const relaxFilterByKey = (key: RestrictingFilterDiagnostic['key']) => {
    if (key === 'query') setSearchQuery('');
    else if (key === 'locality') {
      setSelectedLocality('All Localities');
      onClearLocalityPreset?.();
    } else if (key === 'category') handleCategoryChange('All');
    else if (key === 'subType') setPropertySubType('All');
    else if (key === 'bhk') setPreferredBhk('Any');
    else if (key === 'furnishing') setPreferredFurnishing('Any');
    else if (key === 'budget') {
      setMinBudget(0);
      setMaxBudget(maxRentBound);
    } else if (key === 'metro') setRequiresMetroOnly(false);
    else if (key === 'source') setSelectedSource('All');
    else if (key === 'amenities') setSelectedAmenities([]);
  };

  interface ActiveChip {
    id: string;
    label: string;
    onRemove: () => void;
  }

  const activeFilterChips: ActiveChip[] = [];
  if (searchQuery.trim()) {
    activeFilterChips.push({
      id: 'query',
      label: `Search: "${searchQuery.trim()}"`,
      onRemove: () => setSearchQuery(''),
    });
  }
  if (selectedCategory !== 'All') {
    activeFilterChips.push({
      id: 'category',
      label: `Category: ${selectedCategory}`,
      onRemove: () => handleCategoryChange('All'),
    });
  }
  if (propertySubType !== 'All') {
    activeFilterChips.push({
      id: 'subType',
      label: `Type: ${propertySubType}`,
      onRemove: () => setPropertySubType('All'),
    });
  }
  if (selectedLocality !== 'All Localities') {
    activeFilterChips.push({
      id: 'locality',
      label: `Locality: ${selectedLocality}`,
      onRemove: () => {
        setSelectedLocality('All Localities');
        onClearLocalityPreset?.();
      },
    });
  }
  if (preferredBhk !== 'Any') {
    activeFilterChips.push({
      id: 'bhk',
      label: `BHK: ${preferredBhk}`,
      onRemove: () => setPreferredBhk('Any'),
    });
  }
  if (preferredFurnishing !== 'Any') {
    activeFilterChips.push({
      id: 'furnishing',
      label: `Furnishing: ${preferredFurnishing}`,
      onRemove: () => setPreferredFurnishing('Any'),
    });
  }
  if (maxBudget < maxRentBound || minBudget > 0) {
    activeFilterChips.push({
      id: 'budget',
      label: `Max Rent: ₹${maxBudget.toLocaleString('en-IN')}`,
      onRemove: () => {
        setMinBudget(0);
        setMaxBudget(maxRentBound);
      },
    });
  }
  if (requiresMetroOnly) {
    activeFilterChips.push({
      id: 'metro',
      label: 'Namma Metro Only',
      onRemove: () => setRequiresMetroOnly(false),
    });
  }
  if (selectedSource !== 'All') {
    activeFilterChips.push({
      id: 'source',
      label: `Source: ${SOURCE_CATEGORY_LABELS[selectedSource]}`,
      onRemove: () => setSelectedSource('All'),
    });
  }
  for (const amenity of selectedAmenities) {
    activeFilterChips.push({
      id: `amenity-${amenity}`,
      label: amenity,
      onRemove: () => handleToggleAmenity(amenity),
    });
  }

  const hasActiveFilters = activeFilterChips.length > 0;
  const categoryNoun =
    selectedCategory !== 'All' ? `${selectedCategory.toLowerCase()} ` : '';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Search Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Property Directory & Filter
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Explore Bengaluru PGs, residential homes, and commercial spaces by locality, budget,
            configuration, and amenities
          </p>
        </div>

        {/* Search Input Box */}
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search locality (e.g. Marathahalli, HSR, ecity), 1 BHK, office, shop..."
            className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#144234]/20 focus:border-[#144234] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: Sidebar Filters + Results */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 items-start">
        {/* Filter Controls Sidebar */}
        <div className="lg:col-span-1 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 uppercase tracking-wider">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#144234]" />
              <span>Filters</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-[#144234] normal-case">
                {filteredProperties.length} matching
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-slate-500 hover:text-[#144234] font-medium flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear All</span>
            </button>
          </div>

          {/* Property Category */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700 block">Property Category</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-50 rounded-lg border border-slate-200/80">
              {(['All', 'Student PG', 'Residential', 'Commercial'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`text-[11px] py-1.5 px-2 rounded-md font-medium transition-colors text-center ${
                    selectedCategory === cat
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Property Sub-Type */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Property Type
            </label>
            <select
              value={propertySubType}
              onChange={(e) => setPropertySubType(e.target.value as PropertySubType)}
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              {subTypeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'All' ? 'All Property Types' : opt}
                </option>
              ))}
            </select>
          </div>

          {/* Locality Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Bengaluru Locality
            </label>
            <select
              value={selectedLocality}
              onChange={(e) => setSelectedLocality(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              {availableLocalities.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          {/* Residential BHK & Furnishing */}
          <div className="grid grid-cols-2 gap-2.5">
            {(selectedCategory === 'All' || selectedCategory === 'Residential') && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">BHK</label>
                <select
                  value={preferredBhk}
                  onChange={(e) => setPreferredBhk(e.target.value as PreferredBhkOption)}
                  className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                >
                  {BHK_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              className={`space-y-1.5 ${
                selectedCategory === 'All' || selectedCategory === 'Residential'
                  ? ''
                  : 'col-span-2'
              }`}
            >
              <label className="text-xs font-semibold text-slate-700 block">Furnishing</label>
              <select
                value={preferredFurnishing}
                onChange={(e) =>
                  setPreferredFurnishing(e.target.value as PreferredFurnishingOption)
                }
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
              >
                {FURNISHING_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Data Source Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Data Source Provenance
            </label>
            <select
              value={selectedSource}
              onChange={(e) =>
                setSelectedSource(e.target.value as PropertySourceCategory | 'All')
              }
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              <option value="All">All Data Sources</option>
              {(Object.keys(SOURCE_CATEGORY_LABELS) as PropertySourceCategory[]).map((key) => (
                <option key={key} value={key}>
                  {SOURCE_CATEGORY_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          {/* Budget Range Sliders */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">Max Monthly Rent</label>
              <span className="font-mono tabular-nums font-bold text-[#144234]">
                ₹{maxBudget.toLocaleString('en-IN')}
              </span>
            </div>
            <input
              type="range"
              min={8000}
              max={maxRentBound}
              step={2000}
              value={maxBudget}
              onChange={(e) => setMaxBudget(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>₹8k/mo</span>
              <span>₹{Math.round(maxRentBound / 2000)}k/mo</span>
              <span>₹{Math.round(maxRentBound / 1000)}k/mo</span>
            </div>
          </div>

          {/* Public Transport Filter */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-xs font-semibold text-slate-700 block">
              Transit Connectivity
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={requiresMetroOnly}
                onChange={(e) => setRequiresMetroOnly(e.target.checked)}
                className="rounded accent-[#144234] w-4 h-4"
              />
              <span className="flex items-center gap-1.5">
                <Train className="w-3.5 h-3.5 text-slate-400" />
                <span>Namma Metro Corridor Only</span>
              </span>
            </label>
          </div>

          {/* Amenities Multi-filter with Match All / Match Any */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex justify-between items-center">
              <label className="text-xs font-semibold text-slate-700">Amenities Filter</label>
              {selectedAmenities.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAmenities([])}
                  className="text-[10px] text-[#144234] font-semibold hover:underline"
                >
                  Clear ({selectedAmenities.length})
                </button>
              )}
            </div>

            {/* Match All / Match Any Toggle */}
            <div className="space-y-1.5">
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
                role="group"
                aria-label="Amenity filter match mode"
              >
                <button
                  type="button"
                  aria-pressed={amenityMatchMode === 'all'}
                  onClick={() => setAmenityMatchMode('all')}
                  className={`text-[11px] py-1 px-2 rounded-md font-medium transition-colors ${
                    amenityMatchMode === 'all'
                      ? 'bg-[#144234] text-white shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Match All
                </button>
                <button
                  type="button"
                  aria-pressed={amenityMatchMode === 'any'}
                  onClick={() => setAmenityMatchMode('any')}
                  className={`text-[11px] py-1 px-2 rounded-md font-medium transition-colors ${
                    amenityMatchMode === 'any'
                      ? 'bg-[#144234] text-white shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Match Any
                </button>
              </div>
              <p className="text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/80 leading-snug">
                {amenityMatchMode === 'all'
                  ? 'Mode: Match All (AND) — property must include every selected amenity.'
                  : 'Mode: Match Any (OR) — property must include at least one selected amenity.'}
              </p>
            </div>

            <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
              {availableAmenities.map((amenity) => {
                const checked = selectedAmenities.includes(amenity);
                const count = amenityPresenceCounts.get(amenity) || 0;
                return (
                  <label
                    key={amenity}
                    className={`flex items-center justify-between gap-2 p-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#144234]/8 text-[#144234] font-medium'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleAmenity(amenity)}
                        className="rounded accent-[#144234] w-3.5 h-3.5 shrink-0"
                      />
                      <span className="truncate">{amenity}</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {count}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Results Area */}
        <div className="lg:col-span-3 space-y-4">
          {/* Results Summary & Sorting Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 text-xs">
            <div className="text-slate-600 font-medium flex flex-wrap items-center gap-2">
              <span>
                Showing{' '}
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {filteredProperties.length}
                </span>{' '}
                matching properties
                {selectedCategory !== 'All' && ` in ${selectedCategory}`}
                {selectedLocality !== 'All Localities' && ` · ${selectedLocality}`}
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                ({datasetCounts.sampleCount} Sample · {datasetCounts.verifiedCount} Verified)
              </span>
              {selectedAmenities.length > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-[#144234] border border-emerald-200 text-[11px] font-semibold">
                  {amenityMatchMode === 'all' ? 'Match All' : 'Match Any'} ·{' '}
                  {selectedAmenities.length} amenit{selectedAmenities.length === 1 ? 'y' : 'ies'}
                </span>
              )}
              {hasActiveFilters && selectedAmenities.length === 0 && (
                <span className="text-[11px] text-slate-500">
                  of {properties.length} public listings
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400">Sort by:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="p-1.5 rounded-md bg-slate-50 border border-slate-200 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
              >
                <option value="recommended">Featured Order</option>
                <option value="rent-asc">Rent: Low to High</option>
                <option value="rent-desc">Rent: High to Low</option>
                <option value="community">Community Livability Score</option>
                <option value="distance">Proximity to Transit Hub</option>
              </select>
            </div>
          </div>

          {/* Active Filter Chips Bar */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">
                  Active Filters:
                </span>
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-700 hover:border-rose-300 hover:text-rose-700 transition-colors"
                  >
                    <span>{chip.label}</span>
                    <X className="w-3 h-3 text-slate-400" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleResetFilters}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear All Filters</span>
              </button>
            </div>
          )}

          {/* Cards Grid */}
          {filteredProperties.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProperties.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  onSelect={onSelectProperty}
                  isCompared={compareIds.includes(prop.id)}
                  onToggleCompare={onToggleCompare}
                />
              ))}
            </div>
          ) : (
            /* Helpful Empty State with Restricting Filter & Missing Amenity Diagnostics */
            <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center space-y-5">
              <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>

              {selectedAmenities.length > 0 &&
              amenityMatchMode === 'all' &&
              searchResult.baseMatchingProperties.length > 0 ? (
                <>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900">
                      No {categoryNoun}properties match all your selected amenities
                    </h3>
                    <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
                      No {categoryNoun}properties match all your selected amenities. Try Match Any
                      or remove one amenity.
                    </p>
                  </div>

                  {searchResult.missingAmenityDiagnostics.length > 0 && (
                    <div className="max-w-lg mx-auto text-left bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                      <div className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                        Missing Selected Amenities across {searchResult.determinableAmenityCount}{' '}
                        available {selectedCategory !== 'All' ? `${selectedCategory} ` : ''}
                        {searchResult.determinableAmenityCount === 1 ? 'listing' : 'listings'}
                      </div>
                      <ul className="space-y-1.5 text-xs">
                        {searchResult.missingAmenityDiagnostics.map((diag) => (
                          <li
                            key={diag.amenity}
                            className="flex items-center justify-between gap-3 bg-white px-3 py-2 rounded-lg border border-slate-200/80"
                          >
                            <div className="text-slate-700">
                              <span className="font-semibold text-slate-900">{diag.amenity}</span>
                              <span className="text-slate-500">
                                {' '}
                                —{' '}
                                {diag.missingFromAll
                                  ? `missing from all ${diag.totalEvaluatedCount} available properties`
                                  : `missing from ${diag.missingFromCount} of ${diag.totalEvaluatedCount} available properties`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleToggleAmenity(diag.amenity)}
                              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded border border-rose-200 transition-colors"
                            >
                              <X className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {searchResult.unknownAmenityCount > 0 && (
                        <p className="text-[11px] text-amber-800">
                          Note: {searchResult.unknownAmenityCount} listing(s) have unknown or
                          unavailable amenity data and are excluded from missing-amenity counts.
                        </p>
                      )}
                    </div>
                  )}

                  {searchResult.missingAmenityDiagnostics.length === 0 &&
                    searchResult.unknownAmenityCount > 0 && (
                      <p className="text-xs text-amber-800 max-w-md mx-auto">
                        {searchResult.unknownAmenityCount} matching listing(s) have unknown or
                        unavailable amenity data, so missing amenities cannot be determined.
                      </p>
                    )}

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setAmenityMatchMode('any')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg transition-colors"
                    >
                      Switch to Match Any
                    </button>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Clear All Filters</span>
                    </button>
                  </div>
                </>
              ) : selectedAmenities.length > 0 &&
                amenityMatchMode === 'any' &&
                searchResult.baseMatchingProperties.length > 0 ? (
                <>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900">
                      No {categoryNoun}properties include any selected amenities
                    </h3>
                    <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
                      None of the {searchResult.determinableAmenityCount} available {categoryNoun}
                      listings with known amenity data include your selected amenities.
                    </p>
                    {searchResult.unknownAmenityCount > 0 && (
                      <p className="text-[11px] text-amber-800 max-w-md mx-auto">
                        {searchResult.unknownAmenityCount} listing(s) with unknown amenity data were
                        excluded.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setAmenityMatchMode('all')}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Back to Match All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedAmenities([])}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg transition-colors"
                    >
                      Clear Amenity Filters
                    </button>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Clear All Filters</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900">
                      No properties match your active filters
                    </h3>
                    <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                      No published listings currently satisfy this exact filter combination. Review
                      which active filters are restricting results below:
                    </p>
                  </div>

                  {searchResult.restrictingFactors.length > 0 && (
                    <div className="max-w-lg mx-auto text-left bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                      <div className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                        Filter Impact Breakdown
                      </div>
                      <ul className="space-y-1.5 text-xs">
                        {searchResult.restrictingFactors.map((factor) => (
                          <li
                            key={factor.key}
                            className="flex items-center justify-between gap-3 bg-white px-3 py-2 rounded-lg border border-slate-200/80"
                          >
                            <div className="text-slate-700 min-w-0">
                              <span className="font-semibold text-slate-900">{factor.label}:</span>{' '}
                              <span className="text-slate-600">{factor.currentValue}</span>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {factor.matchesWithoutFilter > 0
                                  ? `${factor.matchesWithoutFilter} matching listing(s) if removed`
                                  : 'Still 0 matches with other active filters'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => relaxFilterByKey(factor.key)}
                              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded border border-rose-200 transition-colors"
                            >
                              <X className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear All Filters</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
