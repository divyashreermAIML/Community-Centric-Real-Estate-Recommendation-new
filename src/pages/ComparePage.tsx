import React, { useState } from 'react';
import { Property, RecommendationPreferences } from '../types/property';
import { calculatePropertySuitability } from '../utils/recommendationEngine';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  sanitizeProvenanceUrl,
} from '../utils/propertySource';
import { 
  GitCompare, 
  Trash2, 
  Plus, 
  Check, 
  X, 
  Sparkles, 
  Train, 
  MapPin, 
  ShieldCheck, 
  Database,
  Clock,
  AlertCircle,
  Info,
  Building,
  ExternalLink
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../utils/imageUtils';
import {
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
} from '../utils/demoEnrichment';
import { getDisplayPriceInfo } from '../utils/marketplaceHelpers';
import { ProvenanceLegend } from '../components/common/ProvenanceLegend';

interface ComparePageProps {
  properties: Property[];
  compareIds: string[];
  onRemoveFromCompare: (id: string) => void;
  onClearCompare: () => void;
  onAddToCompare: (id: string) => void;
  preferences: RecommendationPreferences;
  onSelectProperty: (prop: Property) => void;
}

export const ComparePage: React.FC<ComparePageProps> = ({
  properties,
  compareIds,
  onRemoveFromCompare,
  onClearCompare,
  onAddToCompare,
  preferences,
  onSelectProperty
}) => {
  const [selectedAddId, setSelectedAddId] = useState('');

  // Selected properties objects
  const comparedProperties = properties.filter(p => compareIds.includes(p.id));

  // Compute suitability scores and enrichment disclosures for each compared property
  const scoredProps = comparedProperties.map(p => ({
    property: p,
    suitability: calculatePropertySuitability(p, preferences),
    enrichment: getPropertyDemoEnrichment(p),
    priceInfo: getDisplayPriceInfo(p),
  }));

  // Find "best" values to highlight (only over verified / valid numeric metrics)
  const minRent = scoredProps.length > 0 ? Math.min(...scoredProps.map(s => s.property.rent)) : 0;
  const verifiedDistances = scoredProps
    .map(s => s.property.distance)
    .filter(d => Number.isFinite(d) && d >= 0);
  const minDistance = verifiedDistances.length > 0 ? Math.min(...verifiedDistances) : null;
  const verifiedCommunityScores = scoredProps
    .filter(s => !s.suitability.breakdown.community.isUnknown && s.property.communityScore > 0)
    .map(s => s.property.communityScore);
  const maxCommunity = verifiedCommunityScores.length > 0 ? Math.max(...verifiedCommunityScores) : null;
  const maxSuitability = scoredProps.length > 0 ? Math.max(...scoredProps.map(s => s.suitability.suitabilityScore)) : 0;

  // Unselected properties for dropdown
  const availableToAdd = properties.filter(p => !compareIds.includes(p.id));

  const handleAddSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    if (id) {
      onAddToCompare(id);
      setSelectedAddId('');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <GitCompare className="w-6 h-6 text-[#144234]" />
            <span>Property Comparative Decision Matrix</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Side-by-side evaluation across rent, transit friction, community index, amenities, and MCDA suitability score
          </p>
        </div>

        <div className="flex items-center gap-3">
          {availableToAdd.length > 0 && compareIds.length < 4 && (
            <div className="flex items-center gap-1.5">
              <select
                value={selectedAddId}
                onChange={handleAddSelect}
                className="text-xs p-2 rounded-lg bg-white border border-slate-300 text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
              >
                <option value="">+ Add Property to Compare...</option>
                {availableToAdd.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.locality} · ₹{(p.rent / 1000).toFixed(0)}k)
                  </option>
                ))}
              </select>
            </div>
          )}

          {comparedProperties.length > 0 && (
            <button
              onClick={onClearCompare}
              className="px-3 py-2 text-xs text-rose-700 hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors flex items-center gap-1 font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <ProvenanceLegend compact />

      {comparedProperties.length < 2 ? (
        /* Empty / Insufficient State */
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-4 max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto">
            <GitCompare className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">
              {comparedProperties.length === 1 ? 'Select one more property to compare' : 'Select at least two properties'}
            </h3>
            <p className="text-xs text-slate-500">
              You currently have {comparedProperties.length} property selected. Add properties from the directory or dropdown above to perform a side-by-side comparative analysis.
            </p>
          </div>

          <div className="pt-2">
            <select
              value={selectedAddId}
              onChange={handleAddSelect}
              className="text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-semibold focus:outline-none"
            >
              <option value="">Choose a property to add...</option>
              {availableToAdd.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} - {p.category} ({p.locality})
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        /* Full Comparative Matrix Table */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="p-4 w-48 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                    Evaluation Dimension
                  </th>
                  {scoredProps.map(({ property, enrichment }) => (
                    <th key={property.id} className="p-4 min-w-[240px] align-top">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono text-slate-400">ID: {property.id}</span>
                          <button
                            onClick={() => onRemoveFromCompare(property.id)}
                            className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors"
                            title="Remove from comparison"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <div className="w-full h-28 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                            <img
                              src={enrichment.image.imageUrl || resolvePropertyImageUrl(property.imageUrl, property.category)}
                              alt={property.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const target = e.currentTarget;
                                const catFallback =
                                  enrichment.image.fallbackUrl ||
                                  CATEGORY_FALLBACK_IMAGES[property.category] ||
                                  DEFAULT_FALLBACK_IMAGE;
                                if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                                  target.src = DEFAULT_FALLBACK_IMAGE;
                                } else {
                                  target.src = catFallback;
                                }
                              }}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="text-[10px] font-normal text-slate-500 leading-tight">
                            {enrichment.image.label}
                          </div>
                        </div>

                        <h4 
                          onClick={() => onSelectProperty(property)}
                          className="font-bold text-slate-900 text-sm hover:text-[#144234] cursor-pointer line-clamp-1"
                        >
                          {property.name}
                        </h4>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {/* 1. Category */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Property Category</td>
                  {scoredProps.map(({ property, enrichment }) => (
                    <td key={property.id} className="p-4 font-medium text-slate-800">
                      <div>{property.category}</div>
                      <div className="text-[11px] text-slate-500">
                        {enrichment.transactionType} · {enrichment.marketplaceCategory}
                      </div>
                    </td>
                  ))}
                </tr>

                {/* 2. Monthly Rent / Asking Price & Deposit */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Price &amp; Security Deposit</td>
                  {scoredProps.map(({ property, enrichment, priceInfo }) => {
                    const isBest = property.rent === minRent;
                    return (
                      <td key={property.id} className="p-4 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-base font-bold text-[#144234]">
                            {priceInfo.formattedPrimary}
                          </span>
                          <span className="text-[10px] text-slate-500">{priceInfo.unitLabel}</span>
                          {isBest && priceInfo.transactionType === 'Rent' && (
                            <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-semibold">
                              Lowest
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 font-mono">
                          Deposit: {enrichment.deposit.displayValue}
                        </div>
                        <div
                          className={`text-[10px] font-medium ${
                            PROVENANCE_STATE_META[enrichment.deposit.provenanceState].textClass
                          }`}
                        >
                          {enrichment.deposit.label}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                {/* 3. MCDA Suitability Score */}
                <tr className="bg-emerald-50/40 hover:bg-emerald-50/70">
                  <td className="p-4 font-semibold text-[#144234]">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>MCDA Suitability Score</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-normal">Based on active weights</span>
                  </td>
                  {scoredProps.map(({ property, suitability }) => {
                    const isBest = suitability.suitabilityScore === maxSuitability;
                    return (
                      <td key={property.id} className="p-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-lg font-extrabold text-[#144234]">
                            {suitability.suitabilityScore.toFixed(1)}
                          </span>
                          <span className="text-slate-400">/100</span>
                          {isBest && (
                            <span className="text-[10px] bg-[#144234] text-white px-2 py-0.5 rounded font-semibold">
                              Best Match
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {suitability.matchType === 'over_budget_alternative'
                            ? `Over Budget (+₹${suitability.budgetExcessAmount.toLocaleString('en-IN')})`
                            : suitability.mismatchReasons[0] || 'Eligible under active criteria'}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                {/* 4. Location, Coordinates Precision & Distance */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Distance &amp; GPS Coordinates</td>
                  {scoredProps.map(({ property, enrichment }) => {
                    const hasDistance = Number.isFinite(property.distance) && property.distance >= 0;
                    const isBest = hasDistance && minDistance !== null && property.distance === minDistance;
                    return (
                      <td key={property.id} className="p-4 space-y-1">
                        {hasDistance ? (
                          <>
                            <div className="flex items-center gap-1.5 text-slate-800">
                              <span className="font-mono tabular-nums font-bold text-sm">
                                {property.distance} km
                              </span>
                              {isBest && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-semibold">
                                  Closest
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              to {property.nearestHub || 'Local Hub'}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-xs font-medium text-amber-800">
                              Hub distance not verified
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {property.nearestHub ? `Landmark: ${property.nearestHub}` : 'Hub proximity unverified'}
                            </div>
                          </>
                        )}
                        <div className="text-[10px] text-slate-400">{property.location}</div>
                        <div className="pt-1 border-t border-slate-100 text-[10px]">
                          <span className="font-mono text-slate-600 block">
                            GPS: {enrichment.coordinates.formattedCoords}
                          </span>
                          <span className={PROVENANCE_STATE_META[enrichment.coordinates.provenanceState].textClass}>
                            {enrichment.coordinates.label}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                </tr>

                {/* 5. Public Transport */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Public Transport Access</td>
                  {scoredProps.map(({ property }) => {
                    const sourceInfo = getPropertySourceInfo(property);
                    const isTransportUnknown =
                      sourceInfo.isHistorical ||
                      property.transport?.transportDataStatus === 'unknown';
                    return (
                      <td key={property.id} className="p-4 space-y-1">
                        {isTransportUnknown ? (
                          <>
                            <div className="flex items-center gap-1.5 text-amber-800 font-medium">
                              <Train className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span>Metro distance not verified</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Transit proximity unverified
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 text-slate-800 font-medium">
                              <Train className="w-3.5 h-3.5 text-[#144234]" />
                              <span>
                                {property.transport.metroConnectivity
                                  ? `${property.transport.distanceToMetroKm} km to Metro`
                                  : 'No direct metro'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {property.transport.nearestMetroStation}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {property.transport.busStopProximity}
                            </div>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>

                {/* 6. Community Score */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Community Livability Score</td>
                  {scoredProps.map(({ property, suitability, enrichment }) => {
                    const isBest =
                      !suitability.breakdown.community.isUnknown &&
                      maxCommunity !== null &&
                      property.communityScore === maxCommunity;
                    return (
                      <td key={property.id} className="p-4">
                        {suitability.breakdown.community.isUnknown || !enrichment.community.available ? (
                          <div className="text-xs font-semibold text-amber-800">
                            Unknown / Unavailable
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2">
                              <span className="font-mono tabular-nums font-bold text-base text-slate-900">
                                {enrichment.community.scoreOutOfTen?.toFixed(1)}
                              </span>
                              <span className="text-slate-400">/10</span>
                              <span className="text-[10px] font-mono text-slate-400">
                                ({property.communityScore}/100)
                              </span>
                              {isBest && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-semibold">
                                  Top Rated
                                </span>
                              )}
                            </div>
                            <div
                              className={`text-[10px] font-medium mt-0.5 ${
                                PROVENANCE_STATE_META[enrichment.community.provenanceState].textClass
                              }`}
                            >
                              {enrichment.community.label}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-1 space-y-0.5">
                              {enrichment.community.rubric.map((r) => (
                                <div key={r.criterion}>
                                  {r.criterion}: {r.scoreOutOf25Tenths.toFixed(1)}/{r.maxPoints.toFixed(1)}
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>

                {/* 7. Specs & Layout */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Specifications & Area</td>
                  {scoredProps.map(({ property }) => {
                    const configLabel = getGenuineConfigurationLabel(property);
                    return (
                      <td key={property.id} className="p-4">
                        <div className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                          {property.category === 'Student PG'
                            ? 'PG Room Sharing'
                            : property.category === 'Residential'
                              ? 'BHK Configuration'
                              : 'Unit Layout'}
                        </div>
                        <div className="font-medium text-slate-800">
                          {configLabel}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {property.specs.areaSqFt > 0
                            ? `${property.specs.areaSqFt} sq.ft`
                            : 'Area not specified'}{' '}
                          · {property.specs.furnishing}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                {/* 8. Amenities Checklist */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">
                    Amenities Provided
                    <span className="text-[10px] text-slate-400 block font-normal">Total count &amp; provenance</span>
                  </td>
                  {scoredProps.map(({ property, enrichment }) => (
                    <td key={property.id} className="p-4">
                      <div className="text-xs font-semibold text-slate-800 mb-0.5">
                        {enrichment.amenities.available
                          ? `${enrichment.amenities.amenities.length} amenities`
                          : 'Amenities unavailable'}
                      </div>
                      <div
                        className={`text-[10px] font-medium mb-2 ${
                          PROVENANCE_STATE_META[enrichment.amenities.provenanceState].textClass
                        }`}
                      >
                        {enrichment.amenities.label}
                      </div>
                      {enrichment.amenities.available && (
                        <div className="space-y-1">
                          {enrichment.amenities.amenities.map((a, idx) => (
                            <div key={idx} className="flex items-center gap-1.5 text-[11px] text-slate-600">
                              <Check className="w-3 h-3 text-[#059669] shrink-0" />
                              <span className="truncate">{a}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>

                {/* 9. Verification & Data Source */}
                <tr className="hover:bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Verification & Data Source</td>
                  {scoredProps.map(({ property }) => {
                    const sourceInfo = getPropertySourceInfo(property);
                    const safeUrl = sanitizeProvenanceUrl(sourceInfo.sourceUrl);
                    const updatedDate = sourceInfo.lastUpdatedAt
                      ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '';
                    return (
                      <td key={property.id} className="p-4 space-y-1.5">
                        <div
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            sourceInfo.verificationTone === 'verified'
                              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              : sourceInfo.verificationTone === 'rejected'
                                ? 'text-rose-800 bg-rose-50 border-rose-200'
                                : 'text-amber-800 bg-amber-50 border-amber-200'
                          }`}
                        >
                          {sourceInfo.verificationTone === 'verified' ? (
                            <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" />
                          ) : sourceInfo.verificationTone === 'sample' ? (
                            <Database className="w-3.5 h-3.5 text-amber-700" />
                          ) : sourceInfo.verificationTone === 'rejected' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-700" />
                          )}
                          <span>{sourceInfo.badgeLabel}</span>
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            sourceInfo.isSample
                              ? 'text-amber-800'
                              : sourceInfo.isVerifiedListing
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {sourceInfo.sourceLabel}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {sourceInfo.sourceName}
                          {updatedDate ? ` · Updated ${updatedDate}` : ''}
                        </div>
                        {sourceInfo.isGenuineManualImport && (
                          <div className="pt-1 space-y-0.5 text-[10px]">
                            <div
                              className={`font-semibold ${
                                sourceInfo.availabilityInfo.statusTone === 'confirmed'
                                  ? 'text-emerald-700'
                                  : sourceInfo.availabilityInfo.statusTone === 'stale'
                                    ? 'text-rose-700'
                                    : 'text-amber-800'
                              }`}
                            >
                              {sourceInfo.availabilityInfo.shortBadgeLabel}
                              {sourceInfo.availabilityInfo.confirmationDate
                                ? ` · Check: ${sourceInfo.availabilityInfo.confirmationDate}`
                                : ''}
                            </div>
                            {safeUrl && (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#144234] underline"
                              >
                                <span>Source Link</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                            {sourceInfo.consentedContact && (
                              <div className="text-slate-600 font-mono">
                                Contact: {sourceInfo.consentedContact}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>

                {/* 10. Direct Action */}
                <tr className="bg-slate-50/50">
                  <td className="p-4 font-semibold text-slate-700">Full Inspection</td>
                  {scoredProps.map(({ property, suitability }) => (
                    <td key={property.id} className="p-4">
                      <button
                        onClick={() => onSelectProperty(property)}
                        className="w-full py-2 bg-[#144234] text-white rounded-lg text-xs font-semibold hover:bg-[#1B5441] transition-colors"
                      >
                        Inspect Full Profile
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
