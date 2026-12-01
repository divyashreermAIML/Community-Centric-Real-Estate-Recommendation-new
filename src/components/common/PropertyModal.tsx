import React, { useState, useEffect } from 'react';
import { Property, RecommendationResult } from '../../types/property';
import { 
  X, 
  MapPin, 
  Train, 
  Check, 
  Plus, 
  Sparkles, 
  Car, 
  Compass, 
  AlertCircle,
  MessageSquare,
  Send,
  ShieldCheck,
  Database,
  Clock,
  ExternalLink,
  Phone
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../../utils/imageUtils';
import { useAuth } from '../../context/AuthContext';
import { submitPropertyEnquiryViaApi } from '../../utils/storage';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  isApprovedPublicProperty,
  sanitizeProvenanceUrl,
} from '../../utils/propertySource';
import { PropertyMlPredictionPanel } from './AiRentalPricePredictionCard';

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
  const { user, authFetch } = useAuth();
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [enquiryMsg, setEnquiryMsg] = useState('');
  const [enquirySending, setEnquirySending] = useState(false);
  const [enquirySuccess, setEnquirySuccess] = useState<string | null>(null);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);

  useEffect(() => {
    setEnquiryOpen(false);
    setEnquirySuccess(null);
    setEnquiryError(null);
    setSenderName(user?.fullName || '');
    setSenderEmail(user?.email || '');
    setSenderPhone(user?.phone || '');
    setEnquiryMsg(
      property
        ? `Hi, I am interested in ${property.name} (${property.locality}). Could you share availability and visit timings?`
        : ''
    );
  }, [property?.id, user]);

  if (!property) return null;

  const isPublishedPublic = isApprovedPublicProperty(property);
  const sourceInfo = getPropertySourceInfo(property);
  const configLabel = getGenuineConfigurationLabel(property);
  const safeSourceUrl = sanitizeProvenanceUrl(sourceInfo.sourceUrl);
  const formattedUpdatedAt = sourceInfo.lastUpdatedAt
    ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : 'Not recorded';
  const formattedVerifiedAt = sourceInfo.lastVerifiedAt
    ? new Date(sourceInfo.lastVerifiedAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handleEnquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enquirySending) return;
    setEnquirySending(true);
    setEnquiryError(null);
    setEnquirySuccess(null);

    try {
      await submitPropertyEnquiryViaApi(authFetch, property.id, {
        senderName,
        senderEmail,
        senderPhone,
        message: enquiryMsg,
      });
      setEnquirySuccess('Enquiry sent successfully. The property owner/admin can review it in the portal.');
      setEnquiryOpen(false);
    } catch (err: any) {
      setEnquiryError(err?.message || 'Unable to submit enquiry.');
    } finally {
      setEnquirySending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 animate-in fade-in duration-200">
      <div 
        className="relative bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-slate-200 my-8 max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-xs z-10">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#144234]">{property.category}</span>
            <span>·</span>
            <span className="font-mono">ID: {property.id}</span>
            <span>·</span>
            <span
              className={`font-semibold inline-flex items-center gap-1 ${
                sourceInfo.verificationTone === 'verified'
                  ? 'text-emerald-700'
                  : sourceInfo.verificationTone === 'rejected'
                    ? 'text-rose-700'
                    : 'text-amber-700'
              }`}
            >
              {sourceInfo.verificationTone === 'verified' ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : sourceInfo.verificationTone === 'sample' ? (
                <Database className="w-3.5 h-3.5" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              <span>{sourceInfo.badgeLabel}</span>
            </span>
            <span>·</span>
            <span className="text-slate-600">{sourceInfo.sourceLabel}</span>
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
                {property.specs.areaSqFt > 0 ? `${property.specs.areaSqFt} sq.ft` : 'Area not specified'}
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
                      {sourceInfo.isHistorical || !Number.isFinite(property.deposit) || property.deposit < 0
                        ? 'Unknown'
                        : `₹${property.deposit.toLocaleString('en-IN')}`}
                    </span>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-200/60 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px]">
                      {property.category === 'Student PG'
                        ? 'PG Room Sharing'
                        : property.category === 'Residential'
                          ? 'BHK Configuration'
                          : 'Type / Layout'}
                    </span>
                    <span className="font-medium text-slate-800">{configLabel}</span>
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
                    {sourceInfo.isHistorical || property.transport?.transportDataStatus === 'unknown' ? (
                      <span className="text-amber-800 font-medium">Unknown / Unavailable</span>
                    ) : (
                      <>
                        <span className="font-mono tabular-nums">{property.transport.distanceToMetroKm} km</span> to {property.transport.nearestMetroStation}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2 text-slate-700">
                  <Car className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Bus Stop & Cabs: </span>
                    {sourceInfo.isHistorical || property.transport?.transportDataStatus === 'unknown' ? (
                      <span className="text-amber-800 font-medium">Unknown / Unavailable</span>
                    ) : (
                      <span>{property.transport.busStopProximity} (Cab availability: {property.transport.cabsAvailability})</span>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2 text-slate-700">
                  <Compass className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Distance to Core Hub: </span>
                    {sourceInfo.isHistorical || !Number.isFinite(property.distance) || property.distance < 0 ? (
                      <span className="text-amber-800 font-medium">Unknown / Unavailable</span>
                    ) : (
                      <>
                        <span className="font-mono tabular-nums font-semibold text-[#144234]">{property.distance} km</span>{' '}
                        ({property.nearestHub || 'Local Hub'})
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Availability Confirmation & Freshness Notice (Genuine CSV Imports) */}
          {sourceInfo.isGenuineManualImport && sourceInfo.availabilityInfo.isApplicable && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                sourceInfo.availabilityInfo.statusTone === 'confirmed'
                  ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                  : sourceInfo.availabilityInfo.statusTone === 'stale'
                    ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                    : 'bg-amber-50/90 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>{sourceInfo.availabilityInfo.statusLabel}</span>
                </span>
                {sourceInfo.availabilityInfo.confirmationDate && (
                  <span className="font-mono text-[11px] bg-white/80 px-2 py-0.5 rounded border border-black/10">
                    Confirmed Date: {sourceInfo.availabilityInfo.confirmationDate}
                  </span>
                )}
              </div>
              {sourceInfo.availabilityInfo.warningText && (
                <p className="text-[11px] opacity-90">{sourceInfo.availabilityInfo.warningText}</p>
              )}
            </div>
          )}

          {/* Description */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Overview & Locale Notes</h4>
            <p className="text-sm text-slate-600 leading-relaxed bg-slate-50/50 p-3.5 rounded-xl border border-slate-100">
              {property.description}
            </p>
          </div>

          {/* Suitability Score Breakdown (If Active Recommendation Exists) */}
          {suitabilityData && (
            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#144234]" />
                  <h4 className="text-sm font-bold text-slate-900">
                    MCDA Suitability Score:{' '}
                    <span className="font-mono tabular-nums text-[#144234] text-base">
                      {suitabilityData.suitabilityScore.toFixed(1)} / 100
                    </span>
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  {suitabilityData.matchType === 'over_budget_alternative' && (
                    <span className="text-[11px] font-bold px-2 py-0.5 bg-rose-100 text-rose-800 rounded border border-rose-200">
                      Over Budget by ₹{suitabilityData.budgetExcessAmount.toLocaleString('en-IN')}
                    </span>
                  )}
                  <span className="text-xs font-semibold px-2 py-0.5 bg-[#144234] text-white rounded">
                    {suitabilityData.rank > 0 ? `Rank #${suitabilityData.rank}` : 'Evaluated'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {(
                  [
                    { label: 'Budget Factor', factor: suitabilityData.breakdown.budget, span: false },
                    { label: 'Location Proximity', factor: suitabilityData.breakdown.location, span: false },
                    { label: 'Amenities Alignment', factor: suitabilityData.breakdown.amenities, span: false },
                    { label: 'Transit Connectivity', factor: suitabilityData.breakdown.transport, span: false },
                    { label: 'Community Living Index', factor: suitabilityData.breakdown.community, span: true },
                  ] as const
                ).map(({ label, factor, span }) => (
                  <div
                    key={label}
                    className={`p-2.5 rounded-lg border ${
                      factor.isUnknown || factor.rawScore === null
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-white border-emerald-100'
                    } ${span ? 'sm:col-span-2' : ''}`}
                  >
                    <div className="flex justify-between font-medium text-slate-700 mb-0.5">
                      <span>
                        {label} ({factor.weightPercentage}%)
                      </span>
                      <span className="font-mono">
                        {factor.isUnknown || factor.rawScore === null ? (
                          <span className="text-amber-800">Unavailable (Not Evaluated)</span>
                        ) : (
                          <>
                            +{factor.weightedContribution.toFixed(1)} pts
                            <span className="text-slate-400 ml-1">({factor.rawScore}/100)</span>
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{factor.explanation}</p>
                  </div>
                ))}
              </div>

              {suitabilityData.rankingReasons.length > 0 && (
                <div className="text-[11px] text-slate-700 bg-white/80 p-2.5 rounded-lg border border-emerald-100">
                  <span className="font-semibold text-slate-800">Ranking Summary: </span>
                  <span>{suitabilityData.rankingReasons.join(' ')}</span>
                </div>
              )}
            </div>
          )}

          {/* AI Rental Price Prediction (Supervised Random Forest Valuation) */}
          <PropertyMlPredictionPanel property={property} />

          {/* Granular Community Living Index Breakdown */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Community Score Breakdown</h4>
                <p className="text-xs text-slate-500">
                  {sourceInfo.communityDataUnknown
                    ? `Community livability metrics were not included in the source dataset for ${property.locality}.`
                    : `Aggregated urban livability and safety assessment for ${property.locality}`}
                </p>
              </div>
              <div className="text-right">
                {sourceInfo.communityDataUnknown ? (
                  <span className="text-sm font-semibold font-mono text-amber-800">
                    Unknown
                  </span>
                ) : (
                  <>
                    <span className="text-xl font-bold font-mono tabular-nums text-[#144234]">
                      {property.communityScore}
                    </span>
                    <span className="text-xs text-slate-400">/100</span>
                  </>
                )}
              </div>
            </div>

            {sourceInfo.communityDataUnknown ? (
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg text-xs text-slate-600">
                Community safety, walkability, social amenities, civic infrastructure, and acoustic metrics are marked <span className="font-semibold text-slate-800">Unknown</span> rather than assigned synthetic placeholder scores.
              </div>
            ) : (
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
            )}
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

          {/* Verified Source Link & Consented Contact for Genuine Manual Imports vs Standard Enquiry Form */}
          {isPublishedPublic && sourceInfo.isGenuineManualImport ? (
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-[#144234]" />
                    <span>Original Listing Source & Consented Contact</span>
                  </h4>
                  <p className="text-slate-500 mt-0.5">
                    Contact the original provider directly to confirm live room/unit availability before visiting.
                  </p>
                </div>
                {safeSourceUrl && (
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 text-xs font-semibold bg-[#144234] hover:bg-[#1B5441] text-white rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    <span>Open Original Source</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70">
                <div>
                  <span className="text-slate-500">Collected Source: </span>
                  <span className="font-semibold text-slate-800">{sourceInfo.sourceName}</span>
                </div>
                <div>
                  <span className="text-slate-500">Provider Contact: </span>
                  {sourceInfo.consentedContact ? (
                    <span className="font-mono font-semibold text-[#144234]">
                      {sourceInfo.consentedContact} (Consent Granted)
                    </span>
                  ) : (
                    <span className="text-amber-800 font-medium">
                      Withheld — explicit contact consent not granted
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : isPublishedPublic && (
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-[#144234]" />
                    <span>Property Enquiry & Visit Request</span>
                  </h4>
                  <p className="text-xs text-slate-500">
                    Send an enquiry directly to the property manager or owner portal
                  </p>
                </div>
                {!enquiryOpen && (
                  <button
                    type="button"
                    onClick={() => setEnquiryOpen(true)}
                    className="px-3.5 py-2 text-xs font-semibold bg-[#144234] hover:bg-[#1B5441] text-white rounded-lg transition-colors flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Enquiry</span>
                  </button>
                )}
              </div>

              {enquirySuccess && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-medium">
                  {enquirySuccess}
                </div>
              )}

              {enquiryError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs font-medium">
                  {enquiryError}
                </div>
              )}

              {enquiryOpen && (
                <form onSubmit={handleEnquirySubmit} className="space-y-3 pt-2 border-t border-slate-200/80 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      required
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="Your Full Name *"
                      className="p-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="email"
                      required
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      placeholder="Your Email *"
                      className="p-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="text"
                      value={senderPhone}
                      onChange={(e) => setSenderPhone(e.target.value)}
                      placeholder="Phone (Optional)"
                      className="p-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={enquiryMsg}
                    onChange={(e) => setEnquiryMsg(e.target.value)}
                    placeholder="Questions about move-in date, room availability, or house rules..."
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEnquiryOpen(false)}
                      className="px-3 py-1.5 text-slate-600 hover:bg-slate-200/60 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={enquirySending}
                      className="px-4 py-1.5 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-lg flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{enquirySending ? 'Sending...' : 'Submit Enquiry'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Data Provenance & Verification Metadata */}
          <div
            className={`p-4 rounded-xl border text-xs space-y-2.5 ${
              sourceInfo.isSample
                ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                : sourceInfo.isVerifiedListing
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  : sourceInfo.verificationTone === 'rejected'
                    ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                    : 'bg-amber-50/70 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                {sourceInfo.isSample ? (
                  <Database className="w-4 h-4 text-amber-700 shrink-0" />
                ) : sourceInfo.isVerifiedListing ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <span>Data Source & Verification Provenance</span>
              </div>
              <span className="font-semibold px-2 py-0.5 rounded bg-white/80 border border-black/10 text-[11px]">
                {sourceInfo.verificationLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="opacity-70">Data Source Classification: </span>
                <span className="font-semibold">{sourceInfo.sourceLabel}</span>
              </div>
              <div>
                <span className="opacity-70">Source / Provider Name: </span>
                <span className="font-semibold">{sourceInfo.sourceName}</span>
              </div>
              <div>
                <span className="opacity-70">Last Updated: </span>
                <span className="font-mono font-medium">{formattedUpdatedAt}</span>
              </div>
              {formattedVerifiedAt && (
                <div>
                  <span className="opacity-70">Last Verified: </span>
                  <span className="font-mono font-medium">{formattedVerifiedAt}</span>
                </div>
              )}
              {sourceInfo.isGenuineManualImport && (
                <>
                  <div>
                    <span className="opacity-70">Availability Confirmation Date: </span>
                    <span className="font-mono font-medium">
                      {sourceInfo.availabilityInfo.confirmationDate || 'Not recorded'}
                    </span>
                  </div>
                  <div>
                    <span className="opacity-70">Live Availability Status: </span>
                    <span className="font-semibold">{sourceInfo.availabilityInfo.shortBadgeLabel}</span>
                  </div>
                </>
              )}
              {sourceInfo.referenceOrReraId && (
                <div>
                  <span className="opacity-70">Reference / RERA ID: </span>
                  <span className="font-mono font-medium">{sourceInfo.referenceOrReraId}</span>
                </div>
              )}
              {safeSourceUrl && (
                <div>
                  <span className="opacity-70">Source Link: </span>
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline font-medium"
                  >
                    <span>View Reference</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed opacity-90 pt-1 border-t border-black/10">
              {sourceInfo.isSample
                ? `Sample Dataset Notice: This record (${property.verificationStatus}) is part of the academic Bengaluru sample dataset for decision-support evaluation and is NOT a verified real-world property listing.`
                : sourceInfo.isHistorical
                  ? `Historical Dataset Notice: Archival record from ${sourceInfo.sourceName}${sourceInfo.datasetDate ? ` (Posted ${sourceInfo.datasetDate})` : ''}. Not currently available for booking or verified.`
                  : sourceInfo.isGenuineManualImport && sourceInfo.isVerifiedListing
                    ? `Verified Details & Source Notice: Admin confirmed listing attributes and source (${sourceInfo.sourceName}). Live vacancy is tracked separately via the Availability Confirmation Date above and is never auto-assumed.`
                    : sourceInfo.isVerifiedListing
                      ? `Verified Listing Notice: Reviewed and approved by CivicRealms administration (${property.verificationStatus}).`
                      : `Pending / Moderation Notice: Current workflow status is ${sourceInfo.verificationLabel}. Only Admin-approved listings are shown in public recommendations and maps.`}
              {sourceInfo.verificationNotes ? ` Notes: ${sourceInfo.verificationNotes}` : ''}
            </p>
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
