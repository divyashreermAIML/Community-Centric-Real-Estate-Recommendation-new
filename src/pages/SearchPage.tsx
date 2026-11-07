import React, { useState, useMemo } from 'react';
import { Property, PropertyCategory } from '../types/property';
import { PropertyCard } from '../components/common/PropertyCard';
import { BENGALURU_LOCALITIES, ALL_AVAILABLE_AMENITIES } from '../data/initialProperties';
import { 
  Search, 
  Filter, 
  RotateCcw, 
  Building2, 
  SlidersHorizontal,
  Train,
  Check
} from 'lucide-react';

interface SearchPageProps {
  properties: Property[];
  onSelectProperty: (prop: Property) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  properties,
  onSelectProperty,
  compareIds,
  onToggleCompare
}) => {
  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocality, setSelectedLocality] = useState('All Localities');
  const [selectedCategory, setSelectedCategory] = useState<PropertyCategory | 'All'>('All');
  const [maxBudget, setMaxBudget] = useState(200000);
  const [minBudget, setMinBudget] = useState(5000);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [requiresMetroOnly, setRequiresMetroOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recommended' | 'rent-asc' | 'rent-desc' | 'community' | 'distance'>('recommended');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Toggle amenity selection
  const handleToggleAmenity = (amenity: string) => {
    setSelectedAmenities(prev =>
      prev.includes(amenity) ? prev.filter(a => a !== amenity) : [...prev, amenity]
    );
  };

  // Reset all filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedLocality('All Localities');
    setSelectedCategory('All');
    setMaxBudget(200000);
    setMinBudget(5000);
    setSelectedAmenities([]);
    setRequiresMetroOnly(false);
    setSortBy('recommended');
  };

  // Filtered & Sorted properties
  const filteredProperties = useMemo(() => {
    return properties
      .filter(p => {
        // Query text match (name, location, nearestHub)
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matches =
            p.name.toLowerCase().includes(q) ||
            p.location.toLowerCase().includes(q) ||
            p.locality.toLowerCase().includes(q) ||
            p.nearestHub.toLowerCase().includes(q);
          if (!matches) return false;
        }

        // Locality filter
        if (selectedLocality !== 'All Localities' && p.locality.toLowerCase() !== selectedLocality.toLowerCase()) {
          return false;
        }

        // Category filter
        if (selectedCategory !== 'All' && p.category !== selectedCategory) {
          return false;
        }

        // Rent budget range
        if (p.rent < minBudget || p.rent > maxBudget) {
          return false;
        }

        // Metro requirement
        if (requiresMetroOnly && !p.transport.metroConnectivity) {
          return false;
        }

        // Amenities requirement (every selected amenity must be present)
        if (selectedAmenities.length > 0) {
          const hasAllAmenities = selectedAmenities.every(req =>
            p.amenities.some(a => a.toLowerCase().includes(req.toLowerCase()))
          );
          if (!hasAllAmenities) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'rent-asc') return a.rent - b.rent;
        if (sortBy === 'rent-desc') return b.rent - a.rent;
        if (sortBy === 'community') return b.communityScore - a.communityScore;
        if (sortBy === 'distance') return a.distance - b.distance;
        return 0; // Default order
      });
  }, [
    properties,
    searchQuery,
    selectedLocality,
    selectedCategory,
    minBudget,
    maxBudget,
    requiresMetroOnly,
    selectedAmenities,
    sortBy
  ]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Search Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Property Directory & Filter</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Explore and filter Bengaluru properties by micro-market, budget, amenities, and transport
          </p>
        </div>

        {/* Search Input Box */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search locality, college, hub..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#144234]/20 focus:border-[#144234] transition-all"
          />
        </div>
      </div>

      {/* Main Grid: Sidebar Filters + Results */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 items-start">
        
        {/* Filter Controls Sidebar (Desktop) */}
        <div className="lg:col-span-1 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 uppercase tracking-wider">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#144234]" />
              <span>Filters</span>
            </div>
            <button
              onClick={handleResetFilters}
              className="text-xs text-slate-400 hover:text-slate-700 flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          {/* Property Category */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700 block">Property Category</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-50 rounded-lg border border-slate-200/80">
              {(['All', 'Student PG', 'Residential', 'Commercial'] as const).map(cat => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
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

          {/* Locality Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Bengaluru Locality</label>
            <select
              value={selectedLocality}
              onChange={(e) => setSelectedLocality(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              {BENGALURU_LOCALITIES.map(loc => (
                <option key={loc} value={loc}>
                  {loc}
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
              max={200000}
              step={2000}
              value={maxBudget}
              onChange={(e) => setMaxBudget(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>₹8k/mo</span>
              <span>₹100k/mo</span>
              <span>₹200k/mo</span>
            </div>
          </div>

          {/* Public Transport Filter */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-xs font-semibold text-slate-700 block">Transit Connectivity</label>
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

          {/* Amenities Multi-filter */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex justify-between items-center">
              <label className="text-xs font-semibold text-slate-700">Must-Have Amenities</label>
              {selectedAmenities.length > 0 && (
                <span className="text-[10px] text-[#144234] font-semibold">
                  {selectedAmenities.length} selected
                </span>
              )}
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {ALL_AVAILABLE_AMENITIES.slice(0, 10).map((amenity, idx) => {
                const checked = selectedAmenities.includes(amenity);
                return (
                  <label
                    key={idx}
                    className={`flex items-center gap-2 p-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                      checked ? 'bg-[#144234]/8 text-[#144234] font-medium' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleAmenity(amenity)}
                      className="rounded accent-[#144234] w-3.5 h-3.5"
                    />
                    <span className="truncate">{amenity}</span>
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
            <div className="text-slate-600 font-medium">
              Showing <span className="font-mono tabular-nums font-bold text-slate-900">{filteredProperties.length}</span> matching properties
              {selectedCategory !== 'All' && ` in ${selectedCategory}`}
              {selectedLocality !== 'All Localities' && ` · ${selectedLocality}`}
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

          {/* Cards Grid */}
          {filteredProperties.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProperties.map(prop => (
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
            /* Empty State */
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto">
                <Search className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">No properties match your filter criteria</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Try widening your budget range, resetting amenity filters, or selecting "All Localities".
                </p>
              </div>
              <button
                onClick={handleResetFilters}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset All Filters</span>
              </button>
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
