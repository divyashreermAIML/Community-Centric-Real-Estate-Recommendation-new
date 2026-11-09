import React from 'react';
import { Property, RecommendationResult } from '../../types/property';
import { 
  X, 
  MapPin, 
  Train, 
  ShieldCheck, 
  Check, 
  Plus, 
  Sparkles, 
  Info, 
  Car, 
  Compass, 
  AlertCircle 
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../../utils/imageUtils';

interface PropertyModalProps {
  property: Property | null;
  onClose: () => void;
  isCompared?: boolean;
  onToggleCompare?: (id: string) => void;
  suitabilityData?: RecommendationResult | null;
  onOpenMap?: (prop: Property) => void;
}

export const PropertyModal: React.FC<PropertyModalProps> = ({
  property,
  onClose,
  isCompared = false,
  onToggleCompare,
  suitabilityData,
  onOpenMap
}) => {
  if (!property) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 animate-in fade-in duration-200">
      <div 
        className="relative bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-slate-200 my-8 max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-xs z-10">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#144234]">{property.category}</span>
            <span>·</span>
            <span>ID: {property.id}</span>
            <span>·</span>
            <span className="text-amber-700 font-medium">Demo Academic Listing</span>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="overflow-y-auto p-6 space-y-6">
          {/* Main Visual & Key Metrics Header */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="relative aspect-4/3 rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src={resolvePropertyImageUrl(property.imageUrl, property.category)}
                alt={property.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget;
                  const catFallback = CATEGORY_FALLBACK_IMAGES[property.category] || DEFAULT_FALLBACK_IMAGE;
                  if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                    target.src = DEFAULT_FALLBACK_IMAGE;
                  } else {
                    target.src = catFallback;
                  }
                }}
                className="w-full h-full object-cover"
              />
              <div className="absolute bottom-3 right-3 bg-white/95 text-slate-800 text-xs px-2.5 py-1 rounded shadow-xs font-mono">
                {property.specs.areaSqFt} sq.ft
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900 leading-snug">
                  {property.name}
                </h2>
                <div className="flex items-center gap-1.5 text-slate-600 text-xs mt-1">
                  <MapPin className="w-3.5 h-3.5 text-[#144234] shrink-0" />
                  <span>{property.location}</span>
                </div>
              </div>

              {/* Price & Deposit Summary */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="text-[11px] text-slate-500 uppercase tracking-wider block">Monthly Rent</span>
                    <span className="text-2xl font-bold font-mono tabular-nums text-[#144234]">
                      ₹{property.rent.toLocaleString('en-IN')}
                    </span>
                    <span className="text-xs text-slate-500 ml-1">/ month</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-slate-500 uppercase tracking-wider block">Security Deposit</span>
                    <span className="text-sm font-semibold font-mono tabular-nums text-slate-700">
                      ₹{property.deposit.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-200/60 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Type / Layout</span>
                    <span className="font-medium text-slate-800">{property.specs.occupancyOrType}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Furnishing State</span>
                    <span className="font-medium text-slate-800">{property.specs.furnishing}</span>
                  </div>
                </div>
              </div>

              {/* Transit & Commute Highlights */}
              <div className="space-y-2 text-xs">
                <div className="flex items-start gap-2 text-slate-700">
                  <Train className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Metro Connection: </span>
                    <span className="font-mono tabular-nums">{property.transport.distanceToMetroKm} km</span> to {property.transport.nearestMetroStation}
                  </div>
                </div>

                <div className="flex items-start gap-2 text-slate-700">
                  <Car className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Bus Stop & Cabs: </span>
                    <span>{property.transport.busStopProximity} (Cab availability: {property.transport.cabsAvailability})</span>
                  </div>
                </div>

                <div className="flex items-start gap-2 text-slate-700">
                  <Compass className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Distance to Core Hub: </span>
                    <span className="font-mono tabular-nums font-semibold text-[#144234]">{property.distance} km</span> ({property.nearestHub})
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Overview & Locale Notes</h4>
            <p className="text-sm text-slate-600 leading-relaxed bg-slate-50/50 p-3.5 rounded-xl border border-slate-100">
              {property.description}
            </p>
          </div>

          {/* Suitability Score Breakdown (If Active Recommendation Exists) */}
          {suitabilityData && (
            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#144234]" />
                  <h4 className="text-sm font-bold text-slate-900">
                    MCDA Suitability Score: <span className="font-mono tabular-nums text-[#144234] text-base">{suitabilityData.suitabilityScore.toFixed(1)} / 100</span>
                  </h4>
                </div>
                <span className="text-xs font-semibold px-2 py-0.5 bg-[#144234] text-white rounded">
                  Rank #{suitabilityData.rank}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 bg-white rounded-lg border border-emerald-100">
                  <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                    <span>Budget Factor (30%)</span>
                    <span className="font-mono">{suitabilityData.breakdown.budget.rawScore}/100</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{suitabilityData.breakdown.budget.explanation}</p>
                </div>

                <div className="p-2.5 bg-white rounded-lg border border-emerald-100">
                  <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                    <span>Location Proximity (25%)</span>
                    <span className="font-mono">{suitabilityData.breakdown.location.rawScore}/100</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{suitabilityData.breakdown.location.explanation}</p>
                </div>

                <div className="p-2.5 bg-white rounded-lg border border-emerald-100">
                  <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                    <span>Amenities Alignment (20%)</span>
                    <span className="font-mono">{suitabilityData.breakdown.amenities.rawScore}/100</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{suitabilityData.breakdown.amenities.explanation}</p>
                </div>

                <div className="p-2.5 bg-white rounded-lg border border-emerald-100">
                  <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                    <span>Transit Connectivity (15%)</span>
                    <span className="font-mono">{suitabilityData.breakdown.transport.rawScore}/100</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{suitabilityData.breakdown.transport.explanation}</p>
                </div>
              </div>
            </div>
          )}

          {/* Granular Community Living Index Breakdown */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Community Score Breakdown</h4>
                <p className="text-xs text-slate-500">Aggregated urban livability and safety assessment for {property.locality}</p>
              </div>
              <div className="text-right">
                <span className="text-xl font-bold font-mono tabular-nums text-[#144234]">
                  {property.communityScore}
                </span>
                <span className="text-xs text-slate-400">/100</span>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              {[
                { label: 'Safety & Street Lighting', value: property.communityBreakdown.safetyAndLighting, weight: '30%' },
                { label: 'Walkability & Transit Access', value: property.communityBreakdown.walkabilityAndTransit, weight: '25%' },
                { label: 'Social, Cafes & Dining Options', value: property.communityBreakdown.socialAndDining, weight: '20%' },
                { label: 'Civic Infrastructure & Greenery', value: property.communityBreakdown.civicInfrastructure, weight: '15%' },
                { label: 'Acoustic Comfort & Cleanliness', value: property.communityBreakdown.noiseAndCleanliness, weight: '10%' }
              ].map((item, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>{item.label} <span className="text-slate-400 text-[10px]">({item.weight})</span></span>
                    <span className="font-mono tabular-nums font-semibold text-slate-800">{item.value}/100</span>
                  </div>
                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div 
                      className="bg-[#144234] h-full rounded-full transition-all duration-300"
                      style={{ width: `${item.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Amenities Complete Checklist */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Available Amenities & Provisions</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {property.amenities.map((amenity, idx) => (
                <div key={idx} className="flex items-center gap-2 p-2 bg-slate-50 rounded-lg border border-slate-200/60 text-slate-700">
                  <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                  <span className="truncate">{amenity}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Academic Demo Disclaimer per instructions */}
          <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Academic Project Notice: </span>
              <span>This listing is part of a student research dataset ({property.verificationStatus}). Sample data provided for empirical decision model evaluation. Coordinates and property attributes represent realistic Bengaluru urban archetypes.</span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onToggleCompare && (
              <button
                type="button"
                onClick={() => onToggleCompare(property.id)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 ${
                  isCompared
                    ? 'bg-[#144234] text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
                }`}
              >
                {isCompared ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                <span>{isCompared ? 'In Compare List' : 'Add to Compare'}</span>
              </button>
            )}

            {onOpenMap && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMap(property);
                }}
                className="px-3 py-2 text-xs font-semibold bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <MapPin className="w-4 h-4 text-[#144234]" />
                <span>View on Map</span>
              </button>
            )}
          </div>

          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            Close Details
          </button>
        </div>
      </div>
    </div>
  );
};
