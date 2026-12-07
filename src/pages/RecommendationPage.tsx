import React, { useState, useMemo, useEffect } from 'react';
import {
  MarketplaceCategory,
  PreferredBhkOption,
  PreferredFurnishingOption,
  Property,
  RecommendationPreferences,
  RecommendationResult,
  TransactionType,
} from '../types/property';
import {
  formatInrCompact,
  getDisplayPriceInfo,
  MARKETPLACE_CATEGORIES,
} from '../utils/marketplaceHelpers';
import {
  evaluateRecommendations,
  normalizeMcdaWeights,
  OVER_BUDGET_ALTERNATIVES_NOTICE,
} from '../utils/recommendationEngine';
import {
  fetchCurrentMarketFromApi,
  fetchMlPropertyPredictionsFromApi,
  saveStoredPreferences,
  type CurrentMarketApiResponse,
  type MlModelInfoResponse,
} from '../utils/storage';
import type { RentPredictionResult } from '../utils/mlRentModel';
import { InteractiveAiRentPredictor } from '../components/common/AiRentalPricePredictionCard';
import { CurrentMarketPanel } from '../components/common/CurrentMarketPanel';
import {
  getAvailableAmenityOptions,
  getAvailableLocalityOptions,
} from '../utils/amenities';
import {
  Sparkles,
  Calculator,
  Sliders,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  AlertTriangle,
  Building,
  GraduationCap,
  Briefcase,
  Users,
  Database,
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Info,
} from 'lucide-react';
import {
  resolvePropertyImageUrl,
  CATEGORY_FALLBACK_IMAGES,
  DEFAULT_FALLBACK_IMAGE,
} from '../utils/imageUtils';
import { getDatasetCounts, getPropertySourceInfo } from '../utils/propertySource';
import {
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
} from '../utils/demoEnrichment';
import { ProvenanceLegend } from '../components/common/ProvenanceLegend';

interface RecommendationPageProps {
  properties: Property[];
  preferences: RecommendationPreferences;
  onUpdatePreferences: (prefs: RecommendationPreferences) => void;
  onSavePreferences?: (
    prefs: RecommendationPreferences
  ) => Promise<{ preferences?: RecommendationPreferences; error?: string }>;
  isAuthenticated?: boolean;
  onSelectProperty: (prop: Property, recResult?: RecommendationResult) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  savedPropertyIds?: string[];
  onToggleSave?: (id: string) => void;
}

const BROAD_CATEGORY_BY_SEGMENT: Record<
  MarketplaceCategory,
  RecommendationPreferences['preferredCategory']
> = {
  'Residential Apartments': 'Residential',
  'Independent Houses & Villas': 'Residential',
  'PG & Co-Living': 'Student PG',
  'Commercial Office Spaces': 'Commercial',
  'Shops & Retail Spaces': 'Commercial',
  'Plots & Land': 'Residential',
  'Industrial Properties': 'Commercial',
};

const ARCHETYPE_BUDGET_DEFAULTS: Record<
  RecommendationPreferences['userType'],
  { min: number; max: number }
> = {
  Student: { min: 5000, max: 16000 },
  'Working Professional': { min: 15000, max: 60000 },
  Family: { min: 20000, max: 75000 },
  'Startup / Business': { min: 60000, max: 180000 },
};

export const RecommendationPage: React.FC<RecommendationPageProps> = ({
  properties,
  preferences,
  onUpdatePreferences,
  onSavePreferences,
  isAuthenticated = false,
  onSelectProperty,
  compareIds,
  onToggleCompare,
  savedPropertyIds = [],
  onToggleSave,
}) => {
  const [userType, setUserType] = useState(preferences.userType);
  const [preferredCategory, setPreferredCategory] = useState(preferences.preferredCategory);
  const [preferredTransactionType, setPreferredTransactionType] = useState<
    TransactionType | 'All'
  >(preferences.preferredTransactionType || 'All');
  const [preferredMarketplaceCategory, setPreferredMarketplaceCategory] = useState<
    MarketplaceCategory | 'All'
  >(preferences.preferredMarketplaceCategory || 'All');
  const [targetLocality, setTargetLocality] = useState(preferences.targetLocality);
  const [minBudget, setMinBudget] = useState(
    Math.min(preferences.minBudget, preferences.maxBudget)
  );
  const [maxBudget, setMaxBudget] = useState(preferences.maxBudget);
  const [hasCustomBudget, setHasCustomBudget] = useState(false);
  const [maxDistanceKm, setMaxDistanceKm] = useState(preferences.maxDistanceKm);
  const [requiredAmenities, setRequiredAmenities] = useState<string[]>(
    preferences.requiredAmenities
  );
  const [requiresMetro, setRequiresMetro] = useState(preferences.requiresMetro);
  const [minCommunityScore, setMinCommunityScore] = useState(
    Number.isFinite(preferences.minCommunityScore) ? preferences.minCommunityScore : 75
  );
  const [preferredBhk, setPreferredBhk] = useState<PreferredBhkOption>(
    preferences.preferredBhk || 'Any'
  );
  const [preferredFurnishing, setPreferredFurnishing] = useState<PreferredFurnishingOption>(
    preferences.preferredFurnishing || 'Any'
  );
  const [strictLocality, setStrictLocality] = useState(preferences.strictLocality !== false);
  const [strictCategory, setStrictCategory] = useState(preferences.strictCategory !== false);
  const [strictBudget, setStrictBudget] = useState(preferences.strictBudget !== false);
  const [showAdvancedWeights, setShowAdvancedWeights] = useState(false);
  const [weights, setWeights] = useState(preferences.weights);
  const [expandedPropertyId, setExpandedPropertyId] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'ok' | 'err' | 'info';
    message: string;
  } | null>(null);
  const [mlPredictionsById, setMlPredictionsById] = useState<
    Record<string, RentPredictionResult>
  >({});
  const [mlModelInfo, setMlModelInfo] = useState<MlModelInfoResponse | null>(null);
  const [currentMarketSummary, setCurrentMarketSummary] =
    useState<CurrentMarketApiResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetchMlPropertyPredictionsFromApi()
      .then((res) => {
        if (!active) return;
        setMlModelInfo(res.modelInfo);
        setMlPredictionsById(res.predictionsByPropertyId || {});
      })
      .catch(() => {
        // Keep deterministic MCDA operational if ML endpoint is temporarily unavailable
      });

    fetchCurrentMarketFromApi()
      .then((res) => {
        if (!active) return;
        setCurrentMarketSummary(res);
      })
      .catch(() => {
        // Current market panel displays unavailable state gracefully
      });

    return () => {
      active = false;
    };
  }, [properties.length]);

  useEffect(() => {
    const safeMax = Math.max(1000, Number(preferences.maxBudget) || 60000);
    const safeMin = Math.min(safeMax, Math.max(0, Number(preferences.minBudget) || 0));
    setUserType(preferences.userType);
    setPreferredCategory(preferences.preferredCategory);
    setPreferredTransactionType(preferences.preferredTransactionType || 'All');
    setPreferredMarketplaceCategory(preferences.preferredMarketplaceCategory || 'All');
    setTargetLocality(preferences.targetLocality);
    setMinBudget(safeMin);
    setMaxBudget(safeMax);
    setMaxDistanceKm(preferences.maxDistanceKm);
    setRequiredAmenities(preferences.requiredAmenities);
    setRequiresMetro(preferences.requiresMetro);
    setMinCommunityScore(
      Number.isFinite(preferences.minCommunityScore) ? preferences.minCommunityScore : 75
    );
    setPreferredBhk(preferences.preferredBhk || 'Any');
    setPreferredFurnishing(preferences.preferredFurnishing || 'Any');
    setStrictLocality(preferences.strictLocality !== false);
    setStrictCategory(preferences.strictCategory !== false);
    setStrictBudget(preferences.strictBudget !== false);
    setWeights(preferences.weights);
  }, [preferences]);

  const handleMinBudgetChange = (rawVal: number) => {
    const clean = Number.isFinite(rawVal) ? Math.max(0, Math.round(rawVal)) : 0;
    setHasCustomBudget(true);
    setMinBudget(Math.min(clean, maxBudget));
  };

  const handleMaxBudgetChange = (rawVal: number) => {
    const clean = Number.isFinite(rawVal) ? Math.max(1000, Math.round(rawVal)) : 1000;
    setHasCustomBudget(true);
    setMaxBudget(clean);
    if (minBudget > clean) {
      setMinBudget(clean);
    }
  };

  const handleApplyPreset = (
    type: RecommendationPreferences['userType'],
    forcePresetBudget = false
  ) => {
    setUserType(type);
    setPreferredMarketplaceCategory('All');
    setSaveFeedback(null);
    const suggested = ARCHETYPE_BUDGET_DEFAULTS[type];

    if (forcePresetBudget || !hasCustomBudget) {
      setMinBudget(suggested.min);
      setMaxBudget(suggested.max);
      if (forcePresetBudget) setHasCustomBudget(false);
    } else {
      // Preserve user's selected budget ceiling and guarantee min <= max
      setMinBudget((prev) => Math.min(prev, maxBudget));
    }

    if (type === 'Student') {
      setPreferredCategory('Student PG');
      setPreferredBhk('Any');
      setMaxDistanceKm(2.5);
      setRequiredAmenities(['High-Speed WiFi', 'Food / 3 Meals Included', 'Power Backup']);
      setRequiresMetro(false);
    } else if (type === 'Working Professional') {
      setPreferredCategory('Residential');
      setMaxDistanceKm(3.0);
      setRequiredAmenities([
        'High-Speed WiFi',
        'Power Backup',
        'Air Conditioning',
        'Covered Parking',
      ]);
      setRequiresMetro(true);
    } else if (type === 'Family') {
      setPreferredCategory('Residential');
      setMaxDistanceKm(4.0);
      setRequiredAmenities([
        'Power Backup',
        '24/7 Security & CCTV',
        'Covered Parking',
        'Elevator',
        'Gym Access',
      ]);
      setRequiresMetro(true);
    } else {
      setPreferredCategory('Commercial');
      setPreferredBhk('Any');
      setMaxDistanceKm(3.0);
      setRequiredAmenities([
        'High-Speed WiFi',
        'Power Backup',
        'Air Conditioning',
        'Conference Rooms',
        'Elevator',
      ]);
      setRequiresMetro(true);
    }
  };

  const handleResetDefaults = () => {
    setHasCustomBudget(false);
    setPreferredTransactionType('All');
    setPreferredMarketplaceCategory('All');
    setTargetLocality('All Localities');
    setPreferredBhk('Any');
    setPreferredFurnishing('Any');
    setMinCommunityScore(75);
    setStrictLocality(true);
    setStrictCategory(true);
    setStrictBudget(true);
    setSaveFeedback(null);
    handleResetWeights();
    handleApplyPreset('Student', true);
  };

  const handleToggleAmenity = (amenity: string) => {
    setRequiredAmenities((prev) =>
      prev.includes(amenity) ? prev.filter((a) => a !== amenity) : [...prev, amenity]
    );
  };

  const handleResetWeights = () => {
    setWeights({
      budget: 30,
      location: 25,
      amenities: 20,
      transport: 15,
      community: 10,
    });
  };

  const activePrefs: RecommendationPreferences = useMemo(
    () => ({
      userType,
      preferredCategory,
      preferredTransactionType,
      preferredMarketplaceCategory,
      targetLocality,
      minBudget: Math.min(minBudget, maxBudget),
      maxBudget,
      maxDistanceKm,
      requiredAmenities,
      requiresMetro,
      minCommunityScore,
      preferredBhk:
        preferredCategory === 'Student PG' || preferredCategory === 'Commercial'
          ? 'Any'
          : preferredBhk,
      preferredFurnishing,
      strictLocality,
      strictCategory,
      strictBudget,
      weights,
    }),
    [
      userType,
      preferredCategory,
      preferredTransactionType,
      preferredMarketplaceCategory,
      targetLocality,
      minBudget,
      maxBudget,
      maxDistanceKm,
      requiredAmenities,
      requiresMetro,
      minCommunityScore,
      preferredBhk,
      preferredFurnishing,
      strictLocality,
      strictCategory,
      strictBudget,
      weights,
    ]
  );

  const evaluation = useMemo(
    () =>
      evaluateRecommendations(properties, activePrefs, {
        mlPredictionsById,
        currentMarketBenchmarks: currentMarketSummary?.latestBenchmarks,
      }),
    [properties, activePrefs, mlPredictionsById, currentMarketSummary]
  );

  const displayedResults = evaluation.hasExactMatches
    ? evaluation.exactMatches
    : evaluation.nearbyAlternatives;

  const rankedDatasetCounts = useMemo(
    () => getDatasetCounts(displayedResults.map((r) => r.property)),
    [displayedResults]
  );

  const handleSavePreferences = async () => {
    setSaveFeedback(null);
    setSavingPrefs(true);
    try {
      if (onSavePreferences) {
        const result = await onSavePreferences(activePrefs);
        if (result.error) {
          setSaveFeedback({
            type: 'err',
            message: result.error,
          });
          return;
        }
        const saved = result.preferences || activePrefs;
        onUpdatePreferences(saved);
        setSaveFeedback({
          type: 'ok',
          message:
            'Preferences saved to your account and will persist across page refreshes.',
        });
        return;
      }

      if (isAuthenticated) {
        setSaveFeedback({
          type: 'err',
          message:
            'Account preference persistence service is unavailable. Preferences were not saved.',
        });
        return;
      }

      onUpdatePreferences(activePrefs);
      const ok = saveStoredPreferences(activePrefs);
      if (!ok) {
        setSaveFeedback({
          type: 'err',
          message: 'Failed to save guest preferences in browser storage.',
        });
        return;
      }
      setSaveFeedback({
        type: 'info',
        message:
          'Saved in this browser for guest browsing. Sign in to save preferences permanently to your user account.',
      });
    } catch (err: any) {
      setSaveFeedback({
        type: 'err',
        message: err?.message || 'Failed to save preferences. Please try again.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const totalWeights =
    weights.budget +
    weights.location +
    weights.amenities +
    weights.transport +
    weights.community;
  const normalizedWeights = useMemo(() => normalizeMcdaWeights(weights), [weights]);

  const bhkSelectorDisabled =
    preferredCategory === 'Student PG' || preferredCategory === 'Commercial';

  const renderRecommendationCard = (result: RecommendationResult) => {
    const isExpanded = expandedPropertyId === result.property.id;
    const sourceInfo = getPropertySourceInfo(result.property);
    const enrichment = getPropertyDemoEnrichment(result.property);
    const updatedLabel = sourceInfo.lastUpdatedAt
      ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : '';
    const isOverBudgetAlt = result.matchType === 'over_budget_alternative';
    const isPartialAlt = result.matchType === 'partial_alternative';

    return (
      <div
        key={result.property.id}
        className={`bg-white rounded-2xl border shadow-xs transition-all overflow-hidden ${
          isOverBudgetAlt
            ? 'border-amber-300 hover:border-amber-400'
            : isPartialAlt
              ? 'border-slate-300 hover:border-slate-400'
              : 'border-slate-200 hover:border-[#144234]/40'
        }`}
      >
        <div className="p-4 sm:p-5 flex flex-col md:flex-row gap-5 items-start">
          {/* Thumbnail */}
          <div className="w-full md:w-44 shrink-0 space-y-1">
            <div className="w-full h-36 rounded-xl overflow-hidden bg-slate-100 relative border border-slate-200">
              <img
                src={enrichment.image.imageUrl || resolvePropertyImageUrl(result.property.imageUrl, result.property.category)}
                alt={result.property.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget;
                  const catFallback =
                    enrichment.image.fallbackUrl ||
                    CATEGORY_FALLBACK_IMAGES[result.property.category] ||
                    DEFAULT_FALLBACK_IMAGE;
                  if (
                    target.src.includes(catFallback) ||
                    target.src.endsWith(DEFAULT_FALLBACK_IMAGE)
                  ) {
                    target.src = DEFAULT_FALLBACK_IMAGE;
                  } else {
                    target.src = catFallback;
                  }
                }}
                className="w-full h-full object-cover"
              />
              <div
                className={`absolute top-2 left-2 text-white text-[11px] font-bold px-2 py-0.5 rounded shadow-xs ${
                  isOverBudgetAlt
                    ? 'bg-amber-700'
                    : isPartialAlt
                      ? 'bg-slate-700'
                      : 'bg-[#144234]'
                }`}
              >
                {isOverBudgetAlt
                  ? `Over-Budget Alternative #${result.rank}`
                  : isPartialAlt
                    ? `Relaxed Alternative #${result.rank}`
                    : `Exact Match · Rank #${result.rank}`}
              </div>
            </div>
            <div
              className={`text-[10px] leading-tight px-2 py-1 rounded border ${
                PROVENANCE_STATE_META[enrichment.image.provenanceState].surfaceClass
              }`}
            >
              {enrichment.image.label}
            </div>
          </div>

          {/* Details Column */}
          <div className="flex-1 space-y-2.5 w-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[#144234]">{result.propertyTypeLabel}</span>
                <span>·</span>
                <span>{result.property.locality}</span>
                <span>·</span>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                    sourceInfo.verificationTone === 'verified'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-900 border-amber-200'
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
                </span>
                {isOverBudgetAlt && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold bg-rose-50 text-rose-800 border-rose-200">
                    <AlertTriangle className="w-3 h-3" />
                    <span>
                      Over Budget by ₹{result.budgetExcessAmount.toLocaleString('en-IN')} (+
                      {result.budgetExcessPercent.toFixed(1)}%)
                    </span>
                  </span>
                )}
              </div>

              {/* Suitability Badge */}
              <div className="flex items-baseline gap-1 bg-emerald-50 text-[#144234] px-2.5 py-1 rounded-lg border border-emerald-200/80">
                <span className="text-[10px] uppercase font-semibold">Suitability:</span>
                <span className="text-base font-bold font-mono tabular-nums">
                  {result.suitabilityScore.toFixed(1)}
                </span>
                <span className="text-[10px] text-slate-400">/100</span>
              </div>
            </div>

            <h3
              onClick={() => onSelectProperty(result.property, result)}
              className="text-base font-bold text-slate-900 hover:text-[#144234] cursor-pointer transition-colors"
            >
              {result.property.name}
            </h3>

            {/* Structured Core Explanation Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/70">
              {(() => {
                const priceDisplay = getDisplayPriceInfo(result.property);
                return (
                  <>
                    <div>
                      <span className="text-slate-500">
                        {priceDisplay.transactionType === 'Buy' ? 'Asking Price: ' : 'Monthly Rent: '}
                      </span>
                      <strong className="font-mono text-[#144234]">
                        {priceDisplay.formattedPrimary}
                        {priceDisplay.transactionType === 'Rent' ? '/mo' : ''}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Budget Match: </span>
                      {result.budgetStatus === 'over_budget' ? (
                        <strong className="text-rose-700">
                          Exceeds by {formatInrCompact(result.budgetExcessAmount)} (+
                          {result.budgetExcessPercent.toFixed(1)}%)
                        </strong>
                      ) : result.budgetStatus === 'within_budget' ? (
                        <strong className="text-emerald-700">
                          Within budget ({formatInrCompact(Math.max(0, maxBudget - priceDisplay.amount))}{' '}
                          buffer)
                        </strong>
                      ) : result.budgetStatus === 'below_min_budget' ? (
                        <strong className="text-emerald-700">Within ceiling (below min target)</strong>
                      ) : (
                        <strong className="text-amber-700">Unknown</strong>
                      )}
                    </div>
                  </>
                );
              })()}
              <div>
                <span className="text-slate-500">Type &amp; BHK: </span>
                <strong className="text-slate-800">{result.propertyTypeLabel}</strong>
              </div>
              <div>
                <span className="text-slate-500">Area: </span>
                <strong className="font-mono text-slate-800">
                  {result.property.specs?.areaSqFt > 0
                    ? `${result.property.specs.areaSqFt.toLocaleString('en-IN')} sq.ft`
                    : 'Not specified'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Furnishing: </span>
                <strong className="text-slate-800">{result.property.specs.furnishing}</strong>
                {preferredFurnishing !== 'Any' && (
                  <span
                    className={`ml-1 font-semibold ${
                      result.furnishingMatch ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    ({result.furnishingMatch ? 'Matched' : 'Mismatch'})
                  </span>
                )}
              </div>
              <div>
                <span className="text-slate-500">Amenities Matched: </span>
                <strong className="text-slate-800">
                  {result.breakdown.amenities.isUnknown || !enrichment.amenities.available
                    ? 'Unavailable'
                    : requiredAmenities.length > 0
                      ? `${result.breakdown.amenities.matched.length}/${requiredAmenities.length} (${
                          result.breakdown.amenities.matched.join(', ') || 'None'
                        })`
                      : `${enrichment.amenities.amenities.length} (${enrichment.amenities.label})`}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Community Status: </span>
                <strong
                  className={
                    result.communityDataStatus === 'verified'
                      ? 'text-emerald-700'
                      : result.communityDataStatus === 'sample'
                        ? 'text-amber-800'
                        : 'text-slate-700'
                  }
                >
                  {enrichment.community.available && enrichment.community.scoreOutOfTen !== null
                    ? `${enrichment.community.scoreOutOfTen.toFixed(1)}/10 · ${enrichment.community.label}`
                    : result.communityStatusLabel}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Security Deposit: </span>
                <strong className="font-mono text-slate-800">
                  {enrichment.deposit.displayValue}
                </strong>
                <span className="text-[10px] text-slate-500 ml-1">
                  ({enrichment.deposit.label})
                </span>
              </div>
              <div>
                <span className="text-slate-500">GPS Precision: </span>
                <strong className={PROVENANCE_STATE_META[enrichment.coordinates.provenanceState].textClass}>
                  {enrichment.coordinates.label}
                </strong>
              </div>
              {result.mlValuation && (
                <div className="sm:col-span-2 pt-1 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500">ML Rent Estimate: </span>
                    <strong className="font-mono text-[#0F2744]">
                      ₹{result.mlValuation.predictedRent.toLocaleString('en-IN')}/mo
                    </strong>
                    <span className="text-slate-500 ml-1 font-mono text-[10px]">
                      (P10–P90: ₹{result.mlValuation.intervalLow.toLocaleString('en-IN')}–₹
                      {result.mlValuation.intervalHigh.toLocaleString('en-IN')})
                    </span>
                  </div>
                  <span
                    className={`font-semibold text-[10px] px-1.5 py-0.5 rounded border ${
                      result.mlValuation.domainApplicability === 'direct_residential'
                        ? 'bg-[#0F2744]/5 text-[#0F2744] border-[#0F2744]/20'
                        : 'bg-amber-50 text-amber-900 border-amber-200'
                    }`}
                  >
                    {result.mlValuation.domainApplicability === 'direct_residential'
                      ? `Hybrid Signal: ${result.mlValuation.hybridAdjustmentPoints >= 0 ? '+' : ''}${result.mlValuation.hybridAdjustmentPoints.toFixed(1)} pts`
                      : 'Residential Baseline Only (0 hybrid pts)'}
                  </span>
                </div>
              )}
              {result.currentMarketComparison && (
                <div className="sm:col-span-2 pt-1 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500">
                      Current Market ({result.currentMarketComparison.locality}{' '}
                      {result.currentMarketComparison.bhkLabel}):{' '}
                    </span>
                    <strong className="font-mono text-[#144234]">
                      ₹{result.currentMarketComparison.medianRentInr.toLocaleString('en-IN')}/mo
                    </strong>
                    <span className="text-slate-500 ml-1 font-mono text-[10px]">
                      (P25–P75: ₹
                      {result.currentMarketComparison.p25RentInr.toLocaleString('en-IN')}–₹
                      {result.currentMarketComparison.p75RentInr.toLocaleString('en-IN')}, n=
                      {result.currentMarketComparison.listingsCount},{' '}
                      {result.currentMarketComparison.asOfDate})
                    </span>
                  </div>
                  {result.currentMarketComparison.mlEstimateVsCurrentDiffPercent !== null && (
                    <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-[#144234] border border-emerald-200">
                      {result.currentMarketComparison.mlEstimateVsCurrentDiffPercent >= 0
                        ? '+'
                        : ''}
                      {result.currentMarketComparison.mlEstimateVsCurrentDiffPercent}% vs 2022 ML
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Reasons for Ranking */}
            <div className="space-y-1 text-[11px] text-slate-600">
              <div className="font-semibold text-slate-700">Reasons for ranking:</div>
              <ul className="space-y-0.5 pl-1">
                {result.rankingReasons.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </li>
                ))}
                {result.relaxedConstraints && result.relaxedConstraints.length > 0 && (
                  <li className="flex items-start gap-1.5 text-amber-800 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{result.relaxedConstraints.join(' · ')}</span>
                  </li>
                )}
                {result.mismatchReasons.map((reason, idx) => (
                  <li key={`m-${idx}`} className="flex items-start gap-1.5 text-rose-700">
                    <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>

            {result.unknownFactors.length > 0 && (
              <div className="text-[11px] bg-amber-50/80 border border-amber-200 text-amber-900 px-2.5 py-1.5 rounded-lg flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Unavailable data (not evaluated or penalized): {result.unknownFactors.join(', ')}.
                </span>
              </div>
            )}

            {result.explainableSummary && (
              <div className="text-[11px] bg-[#144234]/5 border border-[#144234]/20 text-slate-700 px-3 py-2 rounded-lg space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#144234]">
                  <span>Decision Confidence: {result.explainableSummary.confidenceLevel}</span>
                  <span className="text-[10px] font-mono text-slate-600">
                    {result.explainableSummary.dataFreshnessLabel}
                  </span>
                </div>
                <p className="leading-relaxed">{result.explainableSummary.narrative}</p>
                {result.explainableSummary.tradeOffs.length > 0 && (
                  <p className="text-[10px] text-amber-800 font-medium">
                    Trade-off: {result.explainableSummary.tradeOffs.join(' · ')}
                  </p>
                )}
              </div>
            )}

            <div className="text-[11px] text-slate-500">
              Source: <strong className="font-medium text-slate-700">{sourceInfo.sourceLabel}</strong>
              {updatedLabel ? ` · Updated ${updatedLabel}` : ''}
            </div>

            {/* Action buttons */}
            <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setExpandedPropertyId(isExpanded ? null : result.property.id)}
                className="text-[#144234] hover:underline font-medium flex items-center gap-1"
              >
                <span>
                  {isExpanded ? 'Hide Score Breakdown' : 'View Explainable Math Breakdown'}
                </span>
                {isExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              <div className="flex items-center gap-2">
                {onToggleSave && (
                  <button
                    type="button"
                    onClick={() => onToggleSave(result.property.id)}
                    className={`p-1.5 text-xs rounded transition-colors border ${
                      savedPropertyIds.includes(result.property.id)
                        ? 'bg-emerald-50 text-[#144234] border-[#144234]/30 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 border-slate-200'
                    }`}
                  >
                    {savedPropertyIds.includes(result.property.id) ? 'Saved' : 'Save'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleCompare(result.property.id)}
                  className={`p-1.5 text-xs rounded transition-colors ${
                    compareIds.includes(result.property.id)
                      ? 'bg-[#144234] text-white'
                      : 'text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {compareIds.includes(result.property.id) ? 'Compared' : '+ Compare'}
                </button>

                <button
                  type="button"
                  onClick={() => onSelectProperty(result.property, result)}
                  className="px-3 py-1.5 bg-[#144234] text-white font-medium rounded-lg text-xs hover:bg-[#1B5441] transition-colors"
                >
                  Details
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Expandable Mathematical Breakdown Accordion */}
        {isExpanded && (
          <div className="bg-slate-50/80 p-5 border-t border-slate-200 text-xs space-y-3 animate-in fade-in duration-150">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
              <span>Multi-Criteria Additive Calculation Breakdown</span>
              <span className="font-mono text-[#144234]">
                Sum = {result.suitabilityScore.toFixed(1)} pts
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(
                [
                  { label: 'Budget', factor: result.breakdown.budget },
                  { label: 'Location', factor: result.breakdown.location },
                  { label: 'Amenities', factor: result.breakdown.amenities },
                  { label: 'Transport', factor: result.breakdown.transport },
                  { label: 'Community', factor: result.breakdown.community },
                ] as const
              ).map(({ label, factor }) => (
                <div
                  key={label}
                  className={`p-3 rounded-xl border ${
                    factor.isUnknown || factor.rawScore === null
                      ? 'bg-amber-50/60 border-amber-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                    <span>
                      {label} ({factor.weightPercentage}%)
                    </span>
                    <span className="font-mono text-[#144234]">
                      {factor.isUnknown || factor.rawScore === null
                        ? 'N/A'
                        : `+${factor.weightedContribution.toFixed(1)} pts`}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mb-1">
                    {factor.isUnknown || factor.rawScore === null
                      ? 'Unavailable (Not Evaluated)'
                      : `Raw: ${factor.rawScore}/100`}
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight">{factor.explanation}</p>
                </div>
              ))}
            </div>
            {result.mlValuation && (
              <div className="p-3 rounded-xl bg-[#0F2744]/5 border border-[#0F2744]/20 text-[11px] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#0F2744]">
                  <span>Hybrid ML + MCDA Signal ({result.mlValuation.modelName})</span>
                  <span className="font-mono tabular-nums">
                    MCDA Base: {(result.mcdaBaseScore ?? result.suitabilityScore).toFixed(1)} pts{' '}
                    {result.mlValuation.hybridAdjustmentPoints >= 0 ? '+' : ''}
                    {result.mlValuation.hybridAdjustmentPoints.toFixed(1)} ML pts ={' '}
                    {result.suitabilityScore.toFixed(1)} pts
                  </span>
                </div>
                <p className="text-slate-600">{result.mlValuation.explanation}</p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 pb-16">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#144234]/10 via-[#144234]/5 to-transparent p-6 rounded-3xl border border-[#144234]/15 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#144234] bg-white px-3 py-1 rounded-md border border-[#144234]/20 shadow-2xs">
            <Calculator className="w-3.5 h-3.5 text-[#144234]" />
            <span>Hybrid ML + Deterministic MCDA Engine</span>
          </div>

          <div className="text-[11px] text-slate-500 font-mono">
            Active Weights: Budget {normalizedWeights.percentages.budget}% · Location{' '}
            {normalizedWeights.percentages.location}% · Amenities{' '}
            {normalizedWeights.percentages.amenities}% · Transit{' '}
            {normalizedWeights.percentages.transport}% · Community{' '}
            {normalizedWeights.percentages.community}%
          </div>
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Hybrid ML + MCDA Property Recommendation Engine
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 max-w-3xl leading-relaxed">
          Provide your exact budget ceiling, BHK/furnishing preferences, mobility constraints, and
          community threshold. Strictly eligible listings are ranked 0–100 with transparent
          Random Forest rental valuation benchmarks and factor audit trails.
        </p>

        <div className="pt-2 flex items-center gap-2 text-[11px] text-slate-600">
          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            Notice: Illustrative sample community scores are academic indicators (not verified
            real-world measurements). Historical 2022 records are excluded from live availability.
          </span>
        </div>
      </div>

      <ProvenanceLegend compact />

      {/* Main Grid: Input Wizard (Left 5 cols) + Ranked Recommendations (Right 7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Preference Input Form */}
        <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#144234]" />
              <span>User Preference Profile</span>
            </h2>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="text-xs text-[#144234] hover:underline"
            >
              Reset to Defaults
            </button>
          </div>

          {/* Quick Archetype Preset Buttons */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                Select User Archetype
              </label>
              {hasCustomBudget && (
                <button
                  type="button"
                  onClick={() => handleApplyPreset(userType, true)}
                  className="text-[11px] text-[#144234] hover:underline font-medium"
                >
                  Apply Suggested Budget (₹
                  {ARCHETYPE_BUDGET_DEFAULTS[userType].max.toLocaleString('en-IN')})
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'Student', label: 'College Student', icon: GraduationCap },
                { id: 'Working Professional', label: 'Tech Professional', icon: Briefcase },
                { id: 'Family', label: 'Urban Family', icon: Users },
                { id: 'Startup / Business', label: 'Commercial Startup', icon: Building },
              ].map((preset) => {
                const Icon = preset.icon;
                const isSelected = userType === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      handleApplyPreset(preset.id as RecommendationPreferences['userType'])
                    }
                    className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-medium border text-left transition-all ${
                      isSelected
                        ? 'border-[#144234] bg-[#144234]/8 text-[#144234] font-semibold'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 text-[#144234]" />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
            {hasCustomBudget && (
              <p className="text-[10px] text-slate-500">
                Custom budget preserved when switching archetypes.
              </p>
            )}
            <p className="text-[11px] text-slate-500">
              Archetypes only prefill starting defaults — freely switch Target Category, BHK, Furnishing, and Budget below.
            </p>
          </div>

          {/* Transaction Intent & Segment */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                Transaction Intent
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-50 rounded-lg border border-slate-200">
                {(['All', 'Rent', 'Buy'] as const).map((tx) => (
                  <button
                    key={tx}
                    type="button"
                    onClick={() => {
                      setPreferredTransactionType(tx);
                      if (tx === 'Buy' && maxBudget < 1000000) {
                        setMinBudget(4000000);
                        setMaxBudget(25000000);
                        setHasCustomBudget(true);
                      } else if (tx === 'Rent' && maxBudget > 1000000) {
                        setMinBudget(10000);
                        setMaxBudget(60000);
                        setHasCustomBudget(true);
                      }
                    }}
                    className={`text-[11px] py-1.5 rounded-md font-medium transition-colors ${
                      preferredTransactionType === tx
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tx === 'All' ? 'All' : tx}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                Marketplace Segment
              </label>
              <select
                value={preferredMarketplaceCategory}
                onChange={(e) => {
                  const seg = e.target.value as MarketplaceCategory | 'All';
                  setPreferredMarketplaceCategory(seg);
                  if (seg !== 'All') {
                    const broad = BROAD_CATEGORY_BY_SEGMENT[seg];
                    if (preferredCategory !== 'All' && broad && broad !== preferredCategory) {
                      setPreferredCategory(broad);
                      if (broad !== 'Residential') setPreferredBhk('Any');
                    }
                  }
                  setSaveFeedback(null);
                }}
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
              >
                <option value="All">All 7 Segments</option>
                {MARKETPLACE_CATEGORIES.map((seg) => (
                  <option key={seg} value={seg}>
                    {seg}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Target Category */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Target Category</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-50 rounded-lg border border-slate-200">
              {(['All', 'Student PG', 'Residential', 'Commercial'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setPreferredCategory(cat);
                    if (
                      cat !== 'All' &&
                      preferredMarketplaceCategory !== 'All' &&
                      BROAD_CATEGORY_BY_SEGMENT[preferredMarketplaceCategory] !== cat
                    ) {
                      setPreferredMarketplaceCategory('All');
                    }
                    if (cat === 'Student PG' || cat === 'Commercial') {
                      setPreferredBhk('Any');
                    }
                    setSaveFeedback(null);
                  }}
                  className={`text-[11px] py-1.5 rounded-md font-medium transition-colors ${
                    preferredCategory === cat
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {cat === 'All' ? 'Any' : cat}
                </button>
              ))}
            </div>
          </div>

          {/* BHK & Furnishing Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                Residential BHK
              </label>
              <select
                value={bhkSelectorDisabled ? 'Any' : preferredBhk}
                disabled={bhkSelectorDisabled}
                onChange={(e) => setPreferredBhk(e.target.value as PreferredBhkOption)}
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234] disabled:opacity-50"
              >
                {(['Any', '1 BHK', '2 BHK', '3 BHK', '3+ BHK'] as const).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 'Any' ? 'Any BHK' : opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                Furnishing Preference
              </label>
              <select
                value={preferredFurnishing}
                onChange={(e) =>
                  setPreferredFurnishing(e.target.value as PreferredFurnishingOption)
                }
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
              >
                {(['Any', 'Furnished', 'Semi-Furnished', 'Unfurnished'] as const).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Target Locality */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Target Bengaluru Hub / Locality
            </label>
            <select
              value={targetLocality}
              onChange={(e) => setTargetLocality(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              {getAvailableLocalityOptions(properties).map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          {/* Exact Budget Controls + Slider */}
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50/70 border border-slate-200">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">
                {preferredTransactionType === 'Buy'
                  ? 'Asking Price Range (₹)'
                  : 'Exact Monthly Budget Range (₹)'}
              </label>
              <span className="font-mono tabular-nums font-bold text-[#144234]">
                {preferredTransactionType === 'Buy'
                  ? `${formatInrCompact(minBudget)} – ${formatInrCompact(maxBudget)}`
                  : `₹${minBudget.toLocaleString('en-IN')} – ₹${maxBudget.toLocaleString('en-IN')}`}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase block mb-1">
                  Min Budget (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={maxBudget}
                  step={preferredTransactionType === 'Buy' ? 500000 : 500}
                  value={minBudget}
                  onChange={(e) => handleMinBudgetChange(Number(e.target.value))}
                  aria-label="Minimum monthly budget"
                  className="w-full text-xs font-mono p-2 rounded-lg bg-white border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500 uppercase block mb-1">
                  Max Budget Ceiling (₹)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={preferredTransactionType === 'Buy' ? 100000000 : 500000}
                  step={preferredTransactionType === 'Buy' ? 500000 : 500}
                  value={maxBudget}
                  onChange={(e) => handleMaxBudgetChange(Number(e.target.value))}
                  aria-label="Maximum monthly budget"
                  className="w-full text-xs font-mono p-2 rounded-lg bg-white border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                />
              </div>
            </div>

            <input
              type="range"
              min={preferredTransactionType === 'Buy' ? 2000000 : 4000}
              max={preferredTransactionType === 'Buy' ? 50000000 : 220000}
              step={preferredTransactionType === 'Buy' ? 500000 : 500}
              value={
                preferredTransactionType === 'Buy'
                  ? Math.min(50000000, Math.max(2000000, maxBudget))
                  : Math.min(220000, Math.max(4000, maxBudget))
              }
              onChange={(e) => handleMaxBudgetChange(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 font-mono">
              <span>Strict max filter enabled</span>
              {preferredTransactionType === 'Buy' ? (
                <span>₹20 L – ₹5.00 Cr</span>
              ) : preferredCategory === 'Commercial' && maxBudget < 45000 ? (
                <button
                  type="button"
                  onClick={() => handleMaxBudgetChange(180000)}
                  className="text-[11px] font-sans font-semibold text-[#144234] underline"
                >
                  Expand budget for Commercial (₹1,80,000)
                </button>
              ) : (preferredCategory === 'Residential' || preferredCategory === 'All') &&
                maxBudget <= 16000 ? (
                <button
                  type="button"
                  onClick={() => handleMaxBudgetChange(75000)}
                  className="text-[11px] font-sans font-semibold text-[#144234] underline"
                >
                  Expand budget for {preferredCategory === 'All' ? 'all categories' : 'Residential'} (₹75,000)
                </button>
              ) : (
                <span>₹4,000 – ₹2,20,000+</span>
              )}
            </div>
          </div>

          {/* Max Distance Threshold */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">
                Max Acceptable Distance to Hub
              </label>
              <span className="font-mono tabular-nums font-bold text-[#144234]">
                {maxDistanceKm} km
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={8.0}
              step={0.5}
              value={maxDistanceKm}
              onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
          </div>

          {/* Minimum Community Score Threshold */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">
                Minimum Community Score Threshold
              </label>
              <span className="font-mono tabular-nums font-bold text-[#144234]">
                {minCommunityScore > 0 ? `${minCommunityScore}/100` : 'Any'}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={minCommunityScore}
              onChange={(e) => setMinCommunityScore(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
            <p className="text-[10px] text-slate-500">
              Listings below threshold or lacking community data are excluded from exact matches.
            </p>
          </div>

          {/* Strict Matching Eligibility Controls */}
          <div className="space-y-2 p-3 rounded-xl bg-slate-50/70 border border-slate-200">
            <div className="text-xs font-semibold text-slate-700">
              Strict Eligibility Constraints
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={strictLocality}
                onChange={(e) => setStrictLocality(e.target.checked)}
                className="rounded accent-[#144234] w-4 h-4"
              />
              <span>Strict locality matching (only show selected locality as exact matches)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={strictCategory}
                onChange={(e) => setStrictCategory(e.target.checked)}
                className="rounded accent-[#144234] w-4 h-4"
              />
              <span>Strict property category (never mix other categories into exact matches)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={strictBudget}
                onChange={(e) => setStrictBudget(e.target.checked)}
                className="rounded accent-[#144234] w-4 h-4"
              />
              <span>Strict maximum budget ceiling</span>
            </label>
            <p className="text-[10px] text-slate-500">
              Exact matches always obey your selected locality, category, and max budget. Unchecking a strict box lets separately labelled Relaxed Alternatives appear when zero exact matches exist.
            </p>
          </div>

          {/* Public Transit Requirement */}
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={requiresMetro}
              onChange={(e) => setRequiresMetro(e.target.checked)}
              className="rounded accent-[#144234] w-4 h-4"
            />
            <span>Priority: Walking proximity to Namma Metro (&lt;1.5 km)</span>
          </label>

          {/* Required Amenities */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex justify-between items-center text-xs">
              <label className="font-semibold text-slate-700">
                Priority Amenities (Match Overlap)
              </label>
              <span className="text-[10px] text-slate-400 font-mono">
                {requiredAmenities.length} selected
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
              {getAvailableAmenityOptions(properties).map((amenity, idx) => {
                const checked = requiredAmenities.includes(amenity);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleToggleAmenity(amenity)}
                    className={`text-left p-1.5 rounded text-[11px] truncate border transition-colors ${
                      checked
                        ? 'bg-[#144234]/10 border-[#144234]/30 text-[#144234] font-medium'
                        : 'border-slate-200/80 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {amenity}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Advanced MCDA Weights Toggle */}
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowAdvancedWeights(!showAdvancedWeights)}
              className="w-full flex items-center justify-between text-xs text-slate-600 hover:text-slate-900 py-1"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Sliders className="w-3.5 h-3.5 text-slate-400" />
                <span>Adjust Factor Sensitivity Weights (Current Sum: {totalWeights}%)</span>
              </span>
              {showAdvancedWeights ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showAdvancedWeights && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 mt-2 space-y-3 text-xs">
                <div className="flex justify-between items-center text-[11px] text-slate-500">
                  <span>
                    {totalWeights === 100
                      ? 'Standard weights: 30 / 25 / 20 / 15 / 10'
                      : `Raw sum ${totalWeights}% · Normalized to 100%`}
                  </span>
                  <button
                    type="button"
                    onClick={handleResetWeights}
                    className="text-[#144234] font-medium hover:underline"
                  >
                    Reset
                  </button>
                </div>

                <div className="space-y-2">
                  {[
                    { key: 'budget' as const, label: 'Budget Factor', val: weights.budget },
                    { key: 'location' as const, label: 'Location Factor', val: weights.location },
                    { key: 'amenities' as const, label: 'Amenities Factor', val: weights.amenities },
                    { key: 'transport' as const, label: 'Transport Factor', val: weights.transport },
                    { key: 'community' as const, label: 'Community Factor', val: weights.community },
                  ].map((w) => (
                    <div key={w.key} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span>{w.label}</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {w.val}%
                          {totalWeights !== 100 && (
                            <span className="text-slate-400 font-normal ml-1">
                              ({normalizedWeights.percentages[w.key]}% norm.)
                            </span>
                          )}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={50}
                        step={5}
                        value={w.val}
                        onChange={(e) =>
                          setWeights((prev) => ({ ...prev, [w.key]: Number(e.target.value) }))
                        }
                        className="w-full accent-[#144234] cursor-pointer h-1"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={savingPrefs}
            onClick={() => void handleSavePreferences()}
            className="w-full py-2.5 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{savingPrefs ? 'Saving Preferences...' : 'Save Preferences & Recompute'}</span>
          </button>

          {saveFeedback && (
            <div
              role={saveFeedback.type === 'err' ? 'alert' : 'status'}
              className={`rounded-xl px-3 py-2.5 text-xs border flex items-start gap-2 ${
                saveFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : saveFeedback.type === 'err'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {saveFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : saveFeedback.type === 'err' ? (
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{saveFeedback.message}</span>
            </div>
          )}
        </div>

        {/* Right Column: Ranked Property Recommendations */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                {evaluation.hasExactMatches
                  ? `Exact Matching Recommendations (${evaluation.exactMatches.length})`
                  : 'No Exact Matches Found'}
              </h2>
              <p className="text-xs text-slate-500">
                Evaluated {evaluation.totalPublicEvaluated} approved public listings ·{' '}
                {rankedDatasetCounts.sampleCount} Sample · {rankedDatasetCounts.verifiedCount}{' '}
                Verified
              </p>
            </div>

            <div className="text-xs text-slate-500 font-mono">
              Top match:{' '}
              <span className="font-bold text-[#144234]">
                {evaluation.hasExactMatches && evaluation.exactMatches[0]
                  ? `${evaluation.exactMatches[0].suitabilityScore.toFixed(1)}/100`
                  : '0 exact'}
              </span>
            </div>
          </div>

          {/* No Exact Matches / Over-Budget Notice Banner */}
          {!evaluation.hasExactMatches && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-amber-950">
                    No exact matches fit all selected constraints
                  </h3>
                  <p className="text-xs text-amber-900 font-medium">
                    {evaluation.alternativesMessage || OVER_BUDGET_ALTERNATIVES_NOTICE}
                  </p>
                  {evaluation.emptyReason && (
                    <p className="text-xs text-amber-800/90 leading-relaxed">
                      {evaluation.emptyReason}
                    </p>
                  )}
                </div>
              </div>

              {evaluation.nearbyAlternatives.length === 0 && (
                <div className="pt-2 border-t border-amber-200/70 text-xs text-amber-900 space-y-2">
                  <div>
                    Tip: Increase your maximum budget ceiling, switch category to{' '}
                    <strong>Any</strong>, or relax locality/category/BHK filters below to explore
                    relaxed alternatives. Unrelated listings are never mixed into exact matches.
                  </div>
                  {(strictLocality || strictCategory || strictBudget) && (
                    <div className="flex flex-wrap gap-2">
                      {targetLocality !== 'All Localities' && strictLocality && (
                        <button
                          type="button"
                          onClick={() => setStrictLocality(false)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 font-semibold hover:bg-amber-100/70 transition-colors"
                        >
                          Preview Relaxed Locality Alternatives
                        </button>
                      )}
                      {preferredCategory !== 'All' && strictCategory && (
                        <button
                          type="button"
                          onClick={() => setStrictCategory(false)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 font-semibold hover:bg-amber-100/70 transition-colors"
                        >
                          Preview Relaxed Category Alternatives
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!evaluation.hasExactMatches && evaluation.nearbyAlternatives.length > 0 && (
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-amber-900 bg-amber-100/70 border border-amber-200 px-3.5 py-2 rounded-xl">
              <span>
                Over-Budget Alternatives ({evaluation.nearbyAlternatives.length}) · Within +50% of ₹
                {maxBudget.toLocaleString('en-IN')} Ceiling
              </span>
              <span className="font-mono text-[11px]">Not Exact Matches</span>
            </div>
          )}

          {evaluation.hasExactMatches && evaluation.exactMatches.length === 1 && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-start gap-2.5 text-xs text-slate-700">
              <Info className="w-4 h-4 text-[#144234] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-slate-900">
                  Only 1 strictly eligible property matched all your active criteria.
                </span>{' '}
                Unrelated listings are never padded as exact matches. Widen your locality, budget ceiling, BHK, or community score threshold if you want 2 or more recommendations to compare side by side.
              </div>
            </div>
          )}

          {/* Ranked List (Exact Matches or Explicitly Labelled Nearby Over-Budget Alternatives) */}
          <div className="space-y-4">
            {displayedResults.map((result) => renderRecommendationCard(result))}
          </div>

          {/* Separately Labelled Relaxed Alternatives Section */}
          {!evaluation.hasExactMatches && evaluation.relaxedAlternatives.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs font-bold uppercase tracking-wider text-slate-800 bg-slate-100 border border-slate-300 px-3.5 py-2.5 rounded-xl">
                <span>
                  Relaxed Alternatives ({evaluation.relaxedAlternatives.length}) · Constraints Relaxed
                </span>
                <span className="font-mono text-[11px] text-slate-600">Not Exact Matches</span>
              </div>
              {evaluation.relaxedSummary && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
                  {evaluation.relaxedSummary}
                </p>
              )}
              <div className="space-y-4">
                {evaluation.relaxedAlternatives.map((result) => renderRecommendationCard(result))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Interactive AI Rental Price Prediction Section */}
      <InteractiveAiRentPredictor modelInfo={mlModelInfo} defaultLocality={targetLocality} />

      {/* Source-Verified Current Bengaluru Rental Market Benchmarks */}
      <CurrentMarketPanel
        initialSummary={currentMarketSummary}
        defaultLocality={targetLocality}
      />
    </div>
  );
};
