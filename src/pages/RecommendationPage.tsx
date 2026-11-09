import React, { useState, useMemo } from 'react';
import { Property, RecommendationPreferences, RecommendationResult } from '../types/property';
import { PropertyCard } from '../components/common/PropertyCard';
import { rankProperties } from '../utils/recommendationEngine';
import { saveStoredPreferences } from '../utils/storage';
import { BENGALURU_LOCALITIES, ALL_AVAILABLE_AMENITIES } from '../data/initialProperties';
import { 
  Sparkles, 
  Calculator, 
  RotateCcw, 
  Sliders, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp, 
  AlertCircle,
  HelpCircle,
  Building,
  GraduationCap,
  Briefcase,
  Users
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../utils/imageUtils';

interface RecommendationPageProps {
  properties: Property[];
  preferences: RecommendationPreferences;
  onUpdatePreferences: (prefs: RecommendationPreferences) => void;
  onSelectProperty: (prop: Property, recResult?: RecommendationResult) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
}

export const RecommendationPage: React.FC<RecommendationPageProps> = ({
  properties,
  preferences,
  onUpdatePreferences,
  onSelectProperty,
  compareIds,
  onToggleCompare
}) => {
  // Local editable form state
  const [userType, setUserType] = useState(preferences.userType);
  const [preferredCategory, setPreferredCategory] = useState(preferences.preferredCategory);
  const [targetLocality, setTargetLocality] = useState(preferences.targetLocality);
  const [minBudget, setMinBudget] = useState(preferences.minBudget);
  const [maxBudget, setMaxBudget] = useState(preferences.maxBudget);
  const [maxDistanceKm, setMaxDistanceKm] = useState(preferences.maxDistanceKm);
  const [requiredAmenities, setRequiredAmenities] = useState<string[]>(preferences.requiredAmenities);
  const [requiresMetro, setRequiresMetro] = useState(preferences.requiresMetro);
  const [showAdvancedWeights, setShowAdvancedWeights] = useState(false);
  const [weights, setWeights] = useState(preferences.weights);

  // Expanded explanations drawer for specific properties
  const [expandedPropertyId, setExpandedPropertyId] = useState<string | null>(null);

  // Quick Preset Handlers
  const handleApplyPreset = (type: RecommendationPreferences['userType']) => {
    setUserType(type);
    if (type === 'Student') {
      setPreferredCategory('Student PG');
      setMinBudget(6000);
      setMaxBudget(16000);
      setMaxDistanceKm(2.5);
      setRequiredAmenities(['High-Speed WiFi', 'Food / 3 Meals Included', 'Power Backup']);
      setRequiresMetro(false);
    } else if (type === 'Working Professional') {
      setPreferredCategory('Residential');
      setMinBudget(25000);
      setMaxBudget(55000);
      setMaxDistanceKm(3.0);
      setRequiredAmenities(['High-Speed WiFi', 'Power Backup', 'Air Conditioning', 'Covered Parking']);
      setRequiresMetro(true);
    } else if (type === 'Family') {
      setPreferredCategory('Residential');
      setMinBudget(35000);
      setMaxBudget(75000);
      setMaxDistanceKm(4.0);
      setRequiredAmenities(['Power Backup', '24/7 Security & CCTV', 'Covered Parking', 'Elevator', 'Gym Access']);
      setRequiresMetro(true);
    } else {
      // Startup / Business
      setPreferredCategory('Commercial');
      setMinBudget(75000);
      setMaxBudget(180000);
      setMaxDistanceKm(3.0);
      setRequiredAmenities(['High-Speed WiFi', 'Power Backup', 'Air Conditioning', 'Conference Rooms', 'Elevator']);
      setRequiresMetro(true);
    }
  };

  const handleToggleAmenity = (amenity: string) => {
    setRequiredAmenities(prev =>
      prev.includes(amenity) ? prev.filter(a => a !== amenity) : [...prev, amenity]
    );
  };

  const handleResetWeights = () => {
    setWeights({
      budget: 30,
      location: 25,
      amenities: 20,
      transport: 15,
      community: 10
    });
  };

  // Compile current active preference object
  const activePrefs: RecommendationPreferences = useMemo(() => ({
    userType,
    preferredCategory,
    targetLocality,
    minBudget,
    maxBudget,
    maxDistanceKm,
    requiredAmenities,
    requiresMetro,
    minCommunityScore: 75,
    weights
  }), [
    userType,
    preferredCategory,
    targetLocality,
    minBudget,
    maxBudget,
    maxDistanceKm,
    requiredAmenities,
    requiresMetro,
    weights
  ]);

  // Compute recommendations
  const rankedResults = useMemo(() => {
    return rankProperties(properties, activePrefs);
  }, [properties, activePrefs]);

  // Save changes
  const handleSavePreferences = () => {
    onUpdatePreferences(activePrefs);
    saveStoredPreferences(activePrefs);
  };

  const totalWeights = weights.budget + weights.location + weights.amenities + weights.transport + weights.community;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 pb-16">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#144234]/10 via-[#144234]/5 to-transparent p-6 rounded-3xl border border-[#144234]/15 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#144234] bg-white px-3 py-1 rounded-md border border-[#144234]/20 shadow-2xs">
            <Calculator className="w-3.5 h-3.5 text-[#144234]" />
            <span>Deterministic MCDA Simple Additive Weighting (SAW)</span>
          </div>

          <div className="text-[11px] text-slate-500 font-mono">
            Standard: Budget 30% · Location 25% · Amenities 20% · Transit 15% · Community 10%
          </div>
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Rule-Based Property Recommendation Engine
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 max-w-3xl leading-relaxed">
          Provide your individual budget, mobility constraints, and required amenities. Our multi-criteria algorithm transparently computes a normalized 0–100 suitability score for every listing with an explainable mathematical audit trail.
        </p>

        {/* Academic Notice banner */}
        <div className="pt-2 flex items-center gap-2 text-[11px] text-slate-600">
          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Notice: This is an explainable rule-based decision support system designed for college engineering evaluation, not a trained machine-learning model.</span>
        </div>
      </div>

      {/* Main Grid: Input Wizard (Left 1 col) + Ranked Recommendations (Right 2 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Column: Preference Input Form */}
        <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#144234]" />
              <span>User Preference Profile</span>
            </h2>
            <button
              onClick={() => handleApplyPreset('Student')}
              className="text-xs text-[#144234] hover:underline"
            >
              Reset to Defaults
            </button>
          </div>

          {/* Quick Archetype Preset Buttons */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Select User Archetype</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'Student', label: 'College Student', icon: GraduationCap },
                { id: 'Working Professional', label: 'Tech Professional', icon: Briefcase },
                { id: 'Family', label: 'Urban Family', icon: Users },
                { id: 'Startup / Business', label: 'Commercial Startup', icon: Building }
              ].map(preset => {
                const Icon = preset.icon;
                const isSelected = userType === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => handleApplyPreset(preset.id as any)}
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
          </div>

          {/* Target Category */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Target Category</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-50 rounded-lg border border-slate-200">
              {(['All', 'Student PG', 'Residential', 'Commercial'] as const).map(cat => (
                <button
                  key={cat}
                  onClick={() => setPreferredCategory(cat)}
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

          {/* Target Locality */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Target Bengaluru Hub / Locality</label>
            <select
              value={targetLocality}
              onChange={(e) => setTargetLocality(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              {BENGALURU_LOCALITIES.map(loc => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          {/* Budget Range Slider */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">Monthly Budget Ceiling</label>
              <span className="font-mono tabular-nums font-bold text-[#144234]">
                ₹{maxBudget.toLocaleString('en-IN')}
              </span>
            </div>
            <input
              type="range"
              min={6000}
              max={220000}
              step={2000}
              value={maxBudget}
              onChange={(e) => setMaxBudget(Number(e.target.value))}
              className="w-full accent-[#144234] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>Min: ₹{minBudget.toLocaleString('en-IN')}</span>
              <span>Max: ₹{maxBudget.toLocaleString('en-IN')}</span>
            </div>
          </div>

          {/* Max Distance Threshold */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700">Max Acceptable Distance to Hub</label>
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
              <label className="font-semibold text-slate-700">Priority Amenities (Match Overlap)</label>
              <span className="text-[10px] text-slate-400 font-mono">
                {requiredAmenities.length} selected
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
              {ALL_AVAILABLE_AMENITIES.slice(0, 10).map((amenity, idx) => {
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
              {showAdvancedWeights ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showAdvancedWeights && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 mt-2 space-y-3 text-xs">
                <div className="flex justify-between items-center text-[11px] text-slate-500">
                  <span>Standard weights: 30 / 25 / 20 / 15 / 10</span>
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
                    { key: 'budget', label: 'Budget Factor', val: weights.budget },
                    { key: 'location', label: 'Location Factor', val: weights.location },
                    { key: 'amenities', label: 'Amenities Factor', val: weights.amenities },
                    { key: 'transport', label: 'Transport Factor', val: weights.transport },
                    { key: 'community', label: 'Community Factor', val: weights.community }
                  ].map(w => (
                    <div key={w.key} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span>{w.label}</span>
                        <span className="font-mono tabular-nums font-semibold">{w.val}%</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={50}
                        step={5}
                        value={w.val}
                        onChange={(e) =>
                          setWeights(prev => ({ ...prev, [w.key]: Number(e.target.value) }))
                        }
                        className="w-full accent-[#144234] cursor-pointer h-1"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Action button */}
          <button
            onClick={handleSavePreferences}
            className="w-full py-2.5 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Update & Recompute Recommendations</span>
          </button>
        </div>

        {/* Right Column: Ranked Property Recommendations */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                Ranked Recommendation Results ({rankedResults.length})
              </h2>
              <p className="text-xs text-slate-500">
                Sorted by highest overall MCDA suitability score (0–100)
              </p>
            </div>

            <div className="text-xs text-slate-500 font-mono">
              Top match: <span className="font-bold text-[#144234]">{rankedResults[0]?.suitabilityScore.toFixed(1)}/100</span>
            </div>
          </div>

          {/* Ranked List */}
          <div className="space-y-4">
            {rankedResults.map(result => {
              const isExpanded = expandedPropertyId === result.property.id;
              return (
                <div
                  key={result.property.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs hover:border-[#144234]/40 transition-all overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex flex-col md:flex-row gap-5 items-start">
                    {/* Thumbnail */}
                    <div className="w-full md:w-44 h-32 rounded-xl overflow-hidden bg-slate-100 shrink-0 relative">
                      <img
                        src={resolvePropertyImageUrl(result.property.imageUrl, result.property.category)}
                        alt={result.property.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const target = e.currentTarget;
                          const catFallback = CATEGORY_FALLBACK_IMAGES[result.property.category] || DEFAULT_FALLBACK_IMAGE;
                          if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                            target.src = DEFAULT_FALLBACK_IMAGE;
                          } else {
                            target.src = catFallback;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-2 left-2 bg-[#144234] text-white text-[11px] font-bold px-2 py-0.5 rounded shadow-xs">
                        Rank #{result.rank}
                      </div>
                    </div>

                    {/* Details Column */}
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs text-slate-500">
                          <span className="font-semibold text-[#144234]">{result.property.category}</span>
                          <span> · </span>
                          <span>{result.property.locality}</span>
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

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span className="font-mono tabular-nums font-bold text-[#144234] text-sm">
                          ₹{result.property.rent.toLocaleString('en-IN')}/mo
                        </span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{result.property.distance} km to hub</span>
                        <span>·</span>
                        <span>Community: <strong className="font-mono">{result.property.communityScore}/100</strong></span>
                      </div>

                      {/* Highlights */}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {result.keyHighlights.map((h, i) => (
                          <span
                            key={i}
                            className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-medium"
                          >
                            {h}
                          </span>
                        ))}
                      </div>

                      {/* Action buttons */}
                      <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={() => setExpandedPropertyId(isExpanded ? null : result.property.id)}
                          className="text-[#144234] hover:underline font-medium flex items-center gap-1"
                        >
                          <span>{isExpanded ? 'Hide Score Breakdown' : 'View Explainable Math Breakdown'}</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>

                        <div className="flex items-center gap-2">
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
                        <span className="font-mono text-[#144234]">Sum = {result.suitabilityScore.toFixed(1)} pts</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        {/* Budget */}
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                            <span>Budget (30%)</span>
                            <span className="font-mono text-[#144234]">+{result.breakdown.budget.weightedContribution} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mb-1">
                            Raw: {result.breakdown.budget.rawScore}/100
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            {result.breakdown.budget.explanation}
                          </p>
                        </div>

                        {/* Location */}
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                            <span>Location (25%)</span>
                            <span className="font-mono text-[#144234]">+{result.breakdown.location.weightedContribution} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mb-1">
                            Raw: {result.breakdown.location.rawScore}/100
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            {result.breakdown.location.explanation}
                          </p>
                        </div>

                        {/* Amenities */}
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                            <span>Amenities (20%)</span>
                            <span className="font-mono text-[#144234]">+{result.breakdown.amenities.weightedContribution} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mb-1">
                            Raw: {result.breakdown.amenities.rawScore}/100
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            {result.breakdown.amenities.explanation}
                          </p>
                        </div>

                        {/* Transport */}
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                            <span>Transport (15%)</span>
                            <span className="font-mono text-[#144234]">+{result.breakdown.transport.weightedContribution} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mb-1">
                            Raw: {result.breakdown.transport.rawScore}/100
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            {result.breakdown.transport.explanation}
                          </p>
                        </div>

                        {/* Community */}
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <div className="flex justify-between font-bold text-slate-800 text-[11px] mb-1">
                            <span>Community (10%)</span>
                            <span className="font-mono text-[#144234]">+{result.breakdown.community.weightedContribution} pts</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mb-1">
                            Raw: {result.breakdown.community.rawScore}/100
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight">
                            {result.breakdown.community.explanation}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </div>
  );
};
