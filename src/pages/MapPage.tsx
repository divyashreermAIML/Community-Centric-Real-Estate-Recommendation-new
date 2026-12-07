import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Property, PropertyCategory } from '../types/property';
import { LeafletMap } from '../components/map/LeafletMap';
import { MapPin, Building, Train, ShieldCheck, ArrowUpRight, Filter, Database, Clock } from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../utils/imageUtils';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  isApprovedPublicProperty,
} from '../utils/propertySource';
import {
  getAvailableLocalityOptions,
  normalizePropertyCategory,
  propertyMatchesLocality,
} from '../utils/amenities';
import { fetchCurrentMarketFromApi, type CurrentMarketApiResponse } from '../utils/storage';
import { buildLocalityIntelligenceSnapshot } from '../utils/localityIntelligence';
import {
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
} from '../utils/demoEnrichment';
import { getDisplayPriceInfo } from '../utils/marketplaceHelpers';
import { ProvenanceLegend } from '../components/common/ProvenanceLegend';

interface MapPageProps {
  properties: Property[];
  onSelectProperty: (prop: Property) => void;
  selectedProperty?: Property | null;
}

export const MapPage: React.FC<MapPageProps> = ({
  properties,
  onSelectProperty,
  selectedProperty: externalSelectedProp
}) => {
  const [selectedCategory, setSelectedCategory] = useState<PropertyCategory | 'All'>('All');
  const [selectedLocality, setSelectedLocality] = useState('All Localities');
  const [activeProperty, setActiveProperty] = useState<Property | null>(externalSelectedProp || null);
  const [compareCorridors, setCompareCorridors] = useState<[string, string, string]>([
    'Koramangala',
    'Indiranagar',
    'HSR Layout',
  ]);
  const [marketSummary, setMarketSummary] = useState<CurrentMarketApiResponse | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchCurrentMarketFromApi()
      .then((res) => {
        if (mounted) setMarketSummary(res);
      })
      .catch(() => {
        // Gracefully show catalog metrics only if benchmark endpoint unavailable
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Approved public properties only
  const publicProperties = useMemo(
    () => properties.filter(isApprovedPublicProperty),
    [properties]
  );

  const availableLocalities = useMemo(
    () => getAvailableLocalityOptions(publicProperties),
    [publicProperties]
  );

  const corridorSnapshots = useMemo(
    () =>
      compareCorridors.map((loc) =>
        buildLocalityIntelligenceSnapshot(loc, publicProperties, marketSummary?.latestBenchmarks)
      ),
    [compareCorridors, publicProperties, marketSummary]
  );

  // Keep Location Inspector synchronized when external selectedProperty changes
  useEffect(() => {
    if (!externalSelectedProp) {
      setActiveProperty(null);
      return;
    }
    const matched = publicProperties.find(p => p.id === externalSelectedProp.id) || (isApprovedPublicProperty(externalSelectedProp) ? externalSelectedProp : null);
    setActiveProperty(matched);
    if (matched && selectedCategory !== 'All' && matched.category !== selectedCategory) {
      setSelectedCategory('All');
    }
    if (
      matched &&
      selectedLocality !== 'All Localities' &&
      !propertyMatchesLocality(matched, selectedLocality)
    ) {
      setSelectedLocality('All Localities');
    }
  }, [externalSelectedProp, publicProperties]);

  // Refresh activeProperty metadata if properties list reloads
  useEffect(() => {
    setActiveProperty(prev => {
      if (!prev) return null;
      return publicProperties.find(p => p.id === prev.id) || null;
    });
  }, [publicProperties]);

  // Filter properties
  const filteredProperties = useMemo(() => {
    const normalizedCat =
      selectedCategory === 'All' ? null : normalizePropertyCategory(selectedCategory);
    return publicProperties.filter(p => {
      if (normalizedCat && p.category !== normalizedCat) return false;
      if (
        selectedLocality !== 'All Localities' &&
        !propertyMatchesLocality(p, selectedLocality)
      ) {
        return false;
      }
      return true;
    });
  }, [publicProperties, selectedCategory, selectedLocality]);

  const handleSelectFromMap = useCallback((prop: Property) => {
    setActiveProperty(prop);
    onSelectProperty(prop);
  }, [onSelectProperty]);

  const handleInspectFromMap = useCallback((prop: Property) => {
    setActiveProperty(prop);
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <MapPin className="w-6 h-6 text-[#144234]" />
            <span>Interactive Bengaluru Geographic Map</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Geographic distribution of student PGs, apartments, and tech commercial suites with OpenStreetMap & Leaflet
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Category Selector */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(['All', 'Student PG', 'Residential', 'Commercial'] as const).map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`text-xs py-1 px-2.5 rounded-md font-medium transition-colors ${
                  selectedCategory === cat
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Locality Selector */}
          <select
            value={selectedLocality}
            onChange={(e) => setSelectedLocality(e.target.value)}
            className="text-xs p-2 rounded-lg bg-white border border-slate-300 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
          >
            {availableLocalities.map(loc => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ProvenanceLegend compact />

      {/* Main Map View + Sidebar Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Leaflet Map (Left 8 cols) */}
        <div className="lg:col-span-8 space-y-3">
          <LeafletMap
            properties={filteredProperties}
            onSelectProperty={handleSelectFromMap}
            onInspectProperty={handleInspectFromMap}
            selectedProperty={activeProperty}
            height="580px"
          />

          <div className="text-[11px] text-slate-500 bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Click any map pin to inspect approximate locality coordinates, demo enrichment notices, or verified listings.
            </span>
            <span className="font-mono text-slate-500">
              {filteredProperties.filter((p) => getPropertyDemoEnrichment(p).coordinates.available).length} mapped ·{' '}
              {filteredProperties.filter((p) => !getPropertyDemoEnrichment(p).coordinates.available).length} coords unavailable
            </span>
          </div>
        </div>

        {/* Property Quick Inspector (Right 4 cols) */}
        <div className="lg:col-span-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Location Inspector
            </h3>
            <span className="text-[11px] text-[#144234] font-semibold">
              {filteredProperties.length} properties
            </span>
          </div>

          {activeProperty ? (
            (() => {
              const sourceInfo = getPropertySourceInfo(activeProperty);
              const enrichment = getPropertyDemoEnrichment(activeProperty);
              const priceInfo = getDisplayPriceInfo(activeProperty);
              const updatedLabel = sourceInfo.lastUpdatedAt
                ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '';
              return (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="space-y-1">
                <div className="relative aspect-16/10 rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                  <img
                    src={enrichment.image.imageUrl || resolvePropertyImageUrl(activeProperty.imageUrl, activeProperty.category)}
                    alt={activeProperty.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      const catFallback =
                        enrichment.image.fallbackUrl ||
                        CATEGORY_FALLBACK_IMAGES[activeProperty.category] ||
                        DEFAULT_FALLBACK_IMAGE;
                      if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                        target.src = DEFAULT_FALLBACK_IMAGE;
                      } else {
                        target.src = catFallback;
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2 bg-[#144234] text-white text-[10px] font-bold px-2 py-0.5 rounded">
                    {activeProperty.category}
                  </div>
                  <div
                    className={`absolute top-2 right-2 text-[10px] font-semibold px-2 py-0.5 rounded border shadow-xs flex items-center gap-1 ${
                      sourceInfo.verificationTone === 'verified'
                        ? 'bg-emerald-50/95 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50/95 text-amber-900 border-amber-200'
                    }`}
                  >
                    {sourceInfo.verificationTone === 'verified' ? (
                      <ShieldCheck className="w-3 h-3 text-[#059669]" />
                    ) : sourceInfo.verificationTone === 'sample' ? (
                      <Database className="w-3 h-3 text-amber-700" />
                    ) : (
                      <Clock className="w-3 h-3 text-amber-700" />
                    )}
                    <span>{sourceInfo.badgeLabel}</span>
                  </div>
                </div>
                <div
                  className={`text-[10px] px-2.5 py-1 rounded border font-medium ${
                    PROVENANCE_STATE_META[enrichment.image.provenanceState].surfaceClass
                  }`}
                >
                  {enrichment.image.label}
                </div>
              </div>

              <div>
                <h4 className="text-base font-bold text-slate-900 leading-snug">
                  {activeProperty.name}
                </h4>
                <div className="text-xs text-slate-500 mt-1">
                  {activeProperty.location}
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2 text-xs">
                <div className="flex justify-between items-baseline">
                  <span className="text-slate-500">
                    {priceInfo.transactionType === 'Buy' ? 'Asking Price:' : 'Monthly Rent:'}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-base text-[#144234]">
                    {priceInfo.formattedPrimary}
                    {priceInfo.transactionType === 'Rent' ? '/mo' : ''}
                  </span>
                </div>
                <div className="flex justify-between items-baseline gap-2">
                  <span className="text-slate-500">Security Deposit:</span>
                  <div className="text-right">
                    <span className="font-mono font-semibold text-slate-800 block">
                      {enrichment.deposit.displayValue}
                    </span>
                    <span className="text-[10px] text-slate-500">{enrichment.deposit.label}</span>
                  </div>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    {activeProperty.category === 'Student PG' ? 'Room Sharing:' : 'Configuration:'}
                  </span>
                  <span className="font-medium text-slate-800 text-right">
                    {getGenuineConfigurationLabel(activeProperty)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">GPS Precision:</span>
                  <div className="text-right">
                    <span className="font-mono text-[11px] text-slate-800 block">
                      {enrichment.coordinates.formattedCoords}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${
                        PROVENANCE_STATE_META[enrichment.coordinates.provenanceState].textClass
                      }`}
                    >
                      {enrichment.coordinates.label}
                    </span>
                  </div>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Transit Hub:</span>
                  <span className="font-medium text-slate-800 truncate max-w-[180px] text-right">
                    {sourceInfo.isHistorical ||
                    !Number.isFinite(activeProperty.distance) ||
                    activeProperty.distance < 0
                      ? activeProperty.nearestHub
                        ? `${activeProperty.nearestHub} (Distance not verified)`
                        : 'Hub distance not verified'
                      : `${activeProperty.distance} km from ${activeProperty.nearestHub || 'Local Hub'}`}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Community Score:</span>
                  {sourceInfo.communityDataUnknown || !enrichment.community.available ? (
                    <span className="font-semibold text-amber-800">Unknown</span>
                  ) : (
                    <div className="text-right">
                      <span className="font-mono font-bold text-slate-900 block">
                        {enrichment.community.scoreOutOfTen?.toFixed(1)}/10 ({activeProperty.communityScore}/100)
                      </span>
                      <span
                        className={`text-[10px] font-medium ${
                          PROVENANCE_STATE_META[enrichment.community.provenanceState].textClass
                        }`}
                      >
                        {enrichment.community.label}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Nearest Metro:</span>
                  {sourceInfo.isHistorical ||
                  activeProperty.transport?.transportDataStatus === 'unknown' ? (
                    <span className="text-amber-800 font-medium text-right">
                      Metro distance not verified
                    </span>
                  ) : (
                    <span className="text-slate-800 truncate max-w-[180px] text-right">
                      {activeProperty.transport.nearestMetroStation} ({activeProperty.transport.distanceToMetroKm} km)
                    </span>
                  )}
                </div>
                <div className="pt-1.5 border-t border-slate-200/70 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Amenities:</span>
                    <span className="text-[10px] font-medium text-slate-600 text-right">
                      {enrichment.amenities.label}
                    </span>
                  </div>
                  {enrichment.amenities.available && (
                    <div className="text-[11px] text-slate-700 truncate">
                      {enrichment.amenities.amenities.slice(0, 4).join(' · ')}
                    </div>
                  )}
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-200/70">
                  <span className="text-slate-500">Data Source:</span>
                  <span className="font-medium text-slate-800 truncate max-w-[180px] text-right" title={sourceInfo.sourceName}>
                    {sourceInfo.isGenuineManualImport ? sourceInfo.sourceName : sourceInfo.sourceLabel}
                  </span>
                </div>
                {sourceInfo.isGenuineManualImport && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Availability:</span>
                      <span
                        className={`font-semibold text-right ${
                          sourceInfo.availabilityInfo.statusTone === 'confirmed'
                            ? 'text-emerald-700'
                            : sourceInfo.availabilityInfo.statusTone === 'stale'
                              ? 'text-rose-700'
                              : 'text-amber-800'
                        }`}
                      >
                        {sourceInfo.availabilityInfo.shortBadgeLabel}
                      </span>
                    </div>
                    {sourceInfo.availabilityInfo.confirmationDate && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Last Check Date:</span>
                        <span className="font-mono text-slate-700">
                          {sourceInfo.availabilityInfo.confirmationDate}
                        </span>
                      </div>
                    )}
                  </>
                )}
                {updatedLabel && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Last Updated:</span>
                    <span className="font-mono text-slate-700">{updatedLabel}</span>
                  </div>
                )}
              </div>

              <button
                onClick={() => onSelectProperty(activeProperty)}
                className="w-full py-2.5 bg-[#144234] text-white text-xs font-semibold rounded-xl hover:bg-[#1B5441] transition-colors flex items-center justify-center gap-1.5"
              >
                <span>Open Full Property Profile</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
              );
            })()
          ) : (
            <div className="p-6 text-center text-xs text-slate-500 space-y-2">
              <Building className="w-8 h-8 text-slate-300 mx-auto" />
              <p>Click on any pin on the map or choose from the list below to inspect property specifics.</p>
            </div>
          )}

          {/* Quick list of properties */}
          <div className="pt-3 border-t border-slate-100 space-y-2 max-h-56 overflow-y-auto pr-1">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Browse Locations ({filteredProperties.length})
            </div>
            {filteredProperties.map(p => (
              <div
                key={p.id}
                onClick={() => setActiveProperty(p)}
                className={`p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                  activeProperty?.id === p.id
                    ? 'bg-[#144234]/8 border-[#144234]/40 font-medium'
                    : 'border-slate-100 hover:bg-slate-50'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="truncate max-w-[180px] font-semibold text-slate-800">{p.name}</span>
                  <span className="font-mono text-[11px] text-[#144234]">₹{(p.rent / 1000).toFixed(0)}k</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {p.locality} · {p.category}
                </div>
              </div>
            ))}
          </div>

        </div>

      </div>

      {/* Bengaluru Locality Intelligence Side-by-Side Comparison */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Bengaluru Micro-Market Comparison (Compare 3 Corridors Side-by-Side)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares live catalog asking medians, RentWise snapshots, measured community scores, and nearest Metro distance. Unavailable metrics show explicitly rather than being guessed.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {corridorSnapshots.map((snap, idx) => (
            <div key={idx} className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 space-y-3 text-xs">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Corridor #{idx + 1}
                </label>
                <select
                  value={compareCorridors[idx]}
                  onChange={(e) => {
                    const next: [string, string, string] = [...compareCorridors] as [
                      string,
                      string,
                      string,
                    ];
                    next[idx] = e.target.value;
                    setCompareCorridors(next);
                  }}
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                >
                  {availableLocalities
                    .filter((l) => l !== 'All Localities')
                    .map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                <div className="flex justify-between">
                  <span className="text-slate-500">Active Catalog Listings:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {snap.activeListingsCount} ({snap.rentListingsCount} Rent · {snap.buyListingsCount} Buy)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Catalog Median Rent:</span>
                  <span className="font-mono font-bold text-[#144234]">
                    {snap.medianRentInr !== null
                      ? `₹${snap.medianRentInr.toLocaleString('en-IN')}/mo`
                      : 'Data unavailable'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Buy Price / sq.ft:</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {snap.medianBuyPricePerSqFtInr !== null
                      ? `₹${snap.medianBuyPricePerSqFtInr.toLocaleString('en-IN')}/sq.ft`
                      : 'No Buy listings'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">RentWise Benchmark:</span>
                  <span className="font-mono font-semibold text-[#0F2744]">
                    {snap.currentMarketMedianInr !== null
                      ? `₹${snap.currentMarketMedianInr.toLocaleString('en-IN')}/mo`
                      : 'Data unavailable'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Avg Community Index:</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {snap.avgCommunityScore !== null
                      ? `${snap.avgCommunityScore}/100`
                      : 'Data unavailable'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Nearest Metro (Catalog):</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {snap.nearestMetroKm !== null
                      ? `${snap.nearestMetroKm} km`
                      : 'Data unavailable'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedLocality(snap.locality)}
                className="w-full py-1.5 rounded-lg border border-[#144234]/30 bg-white text-[#144234] font-semibold hover:bg-[#144234]/5 transition-colors"
              >
                Focus Map on {snap.locality}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
