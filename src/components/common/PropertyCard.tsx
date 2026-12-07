import React, { useState } from 'react';
import { Property } from '../../types/property';
import { 
  Building, 
  MapPin, 
  Train, 
  ShieldCheck, 
  Clock,
  Database,
  AlertCircle,
  Check, 
  Plus, 
  ArrowUpRight,
  Sparkles,
  Maximize2,
  Armchair,
  Bookmark,
  Compass
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../../utils/imageUtils';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
} from '../../utils/propertySource';
import {
  getDisplayPriceInfo,
  getPropertyVirtualTour,
  resolveMarketplaceCategory,
} from '../../utils/marketplaceHelpers';
import {
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
} from '../../utils/demoEnrichment';
import { getPropertyContactState } from '../../utils/contactProvider';

interface PropertyCardProps {
  property: Property;
  onSelect: (prop: Property) => void;
  isCompared?: boolean;
  onToggleCompare?: (id: string) => void;
  isSaved?: boolean;
  onToggleSave?: (id: string) => void;
  suitabilityScore?: number;
  rank?: number;
  scoreBreakdownSnippet?: string;
}

export const PropertyCard: React.FC<PropertyCardProps> = ({
  property,
  onSelect,
  isCompared = false,
  onToggleCompare,
  isSaved = false,
  onToggleSave,
  suitabilityScore,
  rank,
  scoreBreakdownSnippet
}) => {
  const [imgFailedCompletely, setImgFailedCompletely] = useState(false);
  const sourceInfo = getPropertySourceInfo(property);
  const enrichment = getPropertyDemoEnrichment(property);
  const contactState = getPropertyContactState(property);
  const resolvedSrc = enrichment.image.imageUrl || resolvePropertyImageUrl(property.imageUrl, property.category);
  const configLabel = getGenuineConfigurationLabel(property);
  const priceInfo = getDisplayPriceInfo(property);
  const tourInfo = getPropertyVirtualTour(property);
  const marketplaceCategory = resolveMarketplaceCategory(property);
  const formattedUpdated = sourceInfo.lastUpdatedAt
    ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  // Category specific icon & color hint
  const categoryLabels = {
    'Student PG': 'Student Co-Living',
    'Residential': 'Residential Home',
    'Commercial': 'Commercial Space'
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all duration-200 flex flex-col group">
      {/* Visual Asset Container */}
      <div className="relative aspect-16/10 bg-slate-100 overflow-hidden">
        {!imgFailedCompletely ? (
          <img
            src={resolvedSrc}
            alt={property.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              const target = e.currentTarget;
              const catFallback =
                enrichment.image.fallbackUrl ||
                CATEGORY_FALLBACK_IMAGES[property.category] ||
                DEFAULT_FALLBACK_IMAGE;
              if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                if (!target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                  target.src = DEFAULT_FALLBACK_IMAGE;
                } else {
                  setImgFailedCompletely(true);
                }
              } else {
                target.src = catFallback;
              }
            }}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400 p-4 text-center">
            <Building className="w-8 h-8 mb-2 opacity-50 text-[#144234]" />
            <span className="text-xs font-medium text-slate-500">{property.name}</span>
          </div>
        )}

        {/* Suitability Rank Badge (if provided) */}
        {rank !== undefined && (
          <div className="absolute top-3 left-3 bg-[#144234] text-white text-xs font-semibold px-2.5 py-1 rounded-md shadow-xs flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Rank #{rank}</span>
          </div>
        )}

        {/* Verification & Data Provenance Badge (Samples are never labeled as Verified) */}
        <div
          className={`absolute top-3 right-3 backdrop-blur-xs text-[11px] font-semibold px-2 py-0.5 rounded border shadow-xs flex items-center gap-1 ${
            sourceInfo.verificationTone === 'verified'
              ? 'bg-emerald-50/95 text-emerald-800 border-emerald-200'
              : sourceInfo.verificationTone === 'rejected'
                ? 'bg-rose-50/95 text-rose-800 border-rose-200'
                : 'bg-amber-50/95 text-amber-900 border-amber-200'
          }`}
        >
          {sourceInfo.verificationTone === 'verified' ? (
            <ShieldCheck className="w-3 h-3 text-[#059669]" />
          ) : sourceInfo.verificationTone === 'sample' ? (
            <Database className="w-3 h-3 text-amber-700" />
          ) : sourceInfo.verificationTone === 'rejected' ? (
            <AlertCircle className="w-3 h-3 text-rose-600" />
          ) : (
            <Clock className="w-3 h-3 text-amber-700" />
          )}
          <span>{sourceInfo.badgeLabel}</span>
        </div>

        {/* Bottom image overlay gradient with Rent or Buy Asking Price */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-transparent p-3 pt-6 flex items-end justify-between text-white">
          <div>
            <div className="text-[11px] text-slate-300 uppercase tracking-wider font-medium flex items-center gap-1.5">
              <span>{priceInfo.transactionType === 'Buy' ? 'Asking Price' : 'Monthly Rent'}</span>
              {priceInfo.transactionType === 'Buy' && priceInfo.pricePerSqFtLabel !== 'N/A' && (
                <span className="font-mono text-[10px] text-emerald-300">
                  · {priceInfo.pricePerSqFtLabel}
                </span>
              )}
            </div>
            <div className="text-xl font-bold font-mono tabular-nums leading-none">
              {priceInfo.formattedPrimary}
              {priceInfo.transactionType === 'Rent' && (
                <span className="text-xs font-sans font-normal text-slate-300 ml-1">/ month</span>
              )}
            </div>
          </div>

          {suitabilityScore !== undefined && (
            <div className="text-right">
              <div className="text-[10px] text-emerald-300 uppercase tracking-wider font-semibold">Suitability Score</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-400">
                {suitabilityScore.toFixed(1)}
                <span className="text-xs text-emerald-200 font-sans">/100</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Image Provenance Caption Strip */}
      <div
        className={`px-3 py-1 text-[10px] font-medium border-b flex items-center justify-between gap-2 ${
          enrichment.image.provenanceState === 'verified'
            ? 'bg-emerald-50/70 border-emerald-100 text-emerald-900'
            : enrichment.image.provenanceState === 'historical'
              ? 'bg-amber-50 border-amber-100 text-amber-900'
              : enrichment.image.isIllustrative
                ? 'bg-sky-50/80 border-sky-100 text-[#0F2744]'
                : 'bg-slate-50 border-slate-100 text-slate-700'
        }`}
      >
        <span className="truncate">{enrichment.image.label}</span>
        <span className="text-[9px] font-semibold uppercase tracking-wide shrink-0 opacity-80">
          {PROVENANCE_STATE_META[enrichment.image.provenanceState].shortLabel}
        </span>
      </div>

      {/* Content Area */}
      <div className="p-4 flex-1 flex flex-col justify-between">
        <div>
          {/* Metadata line: Zero-pill discipline */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1.5">
            <span className="font-medium text-[#144234]">
              {marketplaceCategory !== 'Residential Apartments' && marketplaceCategory !== 'PG & Co-Living' && marketplaceCategory !== 'Commercial Office Spaces'
                ? marketplaceCategory
                : categoryLabels[property.category]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">{configLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{property.locality}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {sourceInfo.isHistorical
                ? 'Hub distance unavailable (Historical)'
                : Number.isFinite(property.distance) && property.distance >= 0
                  ? `${property.distance} km to hub`
                  : 'Hub distance not verified'}
            </span>
            {tourInfo.hasPanorama && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#0F2744]">
                  <Compass className="w-3 h-3" />
                  360° Tour
                </span>
              </>
            )}
          </div>

          {/* Title */}
          <h3 
            onClick={() => onSelect(property)}
            className="text-base font-semibold text-slate-900 hover:text-[#144234] transition-colors cursor-pointer line-clamp-1 mb-1"
          >
            {property.name}
          </h3>

          <p className="text-xs text-slate-500 line-clamp-2 mb-3">
            {property.description}
          </p>

          {/* Key specs and transit highlights */}
          <div className="grid grid-cols-2 gap-2 text-xs py-2 border-y border-slate-100 mb-3">
            <div className="flex items-center gap-1.5 text-slate-600 truncate">
              <Maximize2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate font-mono tabular-nums">
                {property.specs?.areaSqFt > 0
                  ? `${property.specs.areaSqFt.toLocaleString('en-IN')} sq.ft`
                  : 'Area not specified'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-600 truncate">
              <Armchair className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{property.specs?.furnishing || 'Not specified'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-600 truncate">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{property.nearestHub || 'Hub not specified'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-600 truncate">
              <Train className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {sourceInfo.isHistorical || property.transport?.transportDataStatus === 'unknown' ? (
                <span className="truncate text-amber-800 font-medium">
                  Metro distance not verified
                </span>
              ) : (
                <span className="truncate font-mono tabular-nums">
                  {property.transport.metroConnectivity 
                    ? `${property.transport.distanceToMetroKm} km to Metro` 
                    : 'Bus Network Only'}
                </span>
              )}
            </div>
          </div>

          {/* Deposit & Coordinate Precision Summary */}
          <div className="text-[11px] space-y-1 pb-2.5 mb-2.5 border-b border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Deposit:</span>
              <span className="font-mono tabular-nums font-medium text-slate-800 truncate">
                {enrichment.deposit.displayValue}
                {enrichment.deposit.status === 'illustrative_demo' && (
                  <span className="font-sans text-[10px] text-[#0F2744] ml-1">
                    · Illustrative Deposit Estimate
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">GPS Precision:</span>
              <span
                className={`truncate font-medium ${
                  enrichment.coordinates.provenanceState === 'verified'
                    ? 'text-emerald-800'
                    : enrichment.coordinates.isApproximateLocalityCenter
                      ? 'text-[#0F2744]'
                      : 'text-amber-800'
                }`}
                title={enrichment.coordinates.precisionNote}
              >
                {enrichment.coordinates.isApproximateLocalityCenter
                  ? 'Approximate locality location'
                  : enrichment.coordinates.available
                    ? enrichment.coordinates.label
                    : 'Location coordinates unavailable'}
              </span>
            </div>
          </div>

          {/* Amenities tags preview */}
          <div className="space-y-1 mb-3">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-400 font-medium">Amenities</span>
              <span
                className={
                  enrichment.amenities.isIllustrativeDemo
                    ? 'text-[#0F2744] font-medium'
                    : enrichment.amenities.available
                      ? 'text-slate-500'
                      : 'text-amber-800 font-medium'
                }
              >
                {enrichment.amenities.label}
              </span>
            </div>
            {enrichment.amenities.available ? (
              <div className="flex flex-wrap gap-1.5">
                {enrichment.amenities.amenities.slice(0, 3).map((amenity, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] bg-slate-50 text-slate-600 px-2 py-0.5 rounded border border-slate-200/60"
                  >
                    {amenity}
                  </span>
                ))}
                {enrichment.amenities.amenities.length > 3 && (
                  <span className="text-[11px] text-slate-400 self-center">
                    +{enrichment.amenities.amenities.length - 3} more
                  </span>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-amber-800 bg-amber-50/70 px-2 py-1 rounded border border-amber-200/70">
                Amenities unavailable in source dataset
              </div>
            )}
          </div>

          {scoreBreakdownSnippet && (
            <div className="text-[11px] text-emerald-800 bg-emerald-50/80 p-2 rounded mb-3 border border-emerald-200/60">
              {scoreBreakdownSnippet}
            </div>
          )}

          {/* Availability Confirmation Notice for Genuine Imported Listings */}
          {sourceInfo.isGenuineManualImport && sourceInfo.availabilityInfo.isApplicable && (
            <div
              className={`mb-2.5 px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                sourceInfo.availabilityInfo.statusTone === 'confirmed'
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  : sourceInfo.availabilityInfo.statusTone === 'stale'
                    ? 'bg-rose-50/80 border-rose-200 text-rose-900'
                    : 'bg-amber-50/80 border-amber-200 text-amber-900'
              }`}
            >
              <span className="font-semibold truncate">
                {sourceInfo.availabilityInfo.shortBadgeLabel}
              </span>
              {sourceInfo.availabilityInfo.confirmationDate && (
                <span className="font-mono text-[10px] shrink-0">
                  Check: {sourceInfo.availabilityInfo.confirmationDate}
                </span>
              )}
            </div>
          )}

          {/* Provenance & Contact Availability Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 mb-2">
            <span
              className={`font-medium truncate ${
                sourceInfo.isSample
                  ? 'text-amber-800'
                  : sourceInfo.isVerifiedListing
                    ? 'text-emerald-700'
                    : 'text-slate-600'
              }`}
              title={sourceInfo.sourceName}
            >
              Source: {sourceInfo.isGenuineManualImport ? sourceInfo.sourceName : sourceInfo.sourceLabel}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {contactState.cardLabel && (
                <span className="text-[10px] font-semibold text-[#144234]">
                  {contactState.cardLabel}
                </span>
              )}
              {formattedUpdated && (
                <span className="text-[10px] text-slate-400 font-mono">
                  {formattedUpdated}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 mt-auto">
          {/* Community Score Indicator */}
          <div className="flex items-center gap-1.5 text-xs text-slate-600 min-w-0">
            <span className="text-[11px] text-slate-400 shrink-0">Community:</span>
            {sourceInfo.communityDataUnknown || !enrichment.community.available ? (
              <span className="font-semibold text-amber-800 text-[11px]">Unknown</span>
            ) : (
              <span className="flex items-baseline gap-1 truncate">
                <span className="font-mono tabular-nums font-semibold text-[#144234]">
                  {enrichment.community.scoreOutOfTen !== null
                    ? `${enrichment.community.scoreOutOfTen.toFixed(1)}/10`
                    : `${property.communityScore}/100`}
                </span>
                <span
                  className={`text-[10px] font-medium truncate ${
                    enrichment.community.isIllustrativeDemo ? 'text-[#0F2744]' : 'text-emerald-700'
                  }`}
                >
                  {enrichment.community.isIllustrativeDemo
                    ? 'Illustrative Demo Score'
                    : enrichment.community.label}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(property.id)}
                className={`p-1.5 text-xs rounded transition-colors flex items-center gap-1 border ${
                  isSaved
                    ? 'bg-emerald-50 text-[#144234] border-[#144234]/30'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 border-slate-200'
                }`}
                title={isSaved ? 'Remove from saved properties' : 'Save property'}
                aria-label={isSaved ? 'Remove from saved properties' : 'Save property'}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#144234]' : ''}`} />
              </button>
            )}

            {onToggleCompare && (
              <button
                type="button"
                onClick={() => onToggleCompare(property.id)}
                className={`p-1.5 text-xs rounded transition-colors flex items-center gap-1 ${
                  isCompared
                    ? 'bg-[#144234] text-white'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200'
                }`}
                title={isCompared ? 'Remove from comparison' : 'Add to comparison'}
              >
                {isCompared ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline text-[11px]">Compare</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSelect(property)}
              className="px-3 py-1.5 text-xs font-medium text-[#144234] bg-[#144234]/8 hover:bg-[#144234]/15 rounded-md transition-colors flex items-center gap-1"
            >
              <span>Details</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
