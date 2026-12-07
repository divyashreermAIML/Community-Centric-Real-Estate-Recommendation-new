/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Check,
  ChevronRight,
  ChevronLeft,
  Compass,
  Sparkles,
  Train,
  Building2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type {
  DecisionPurpose,
  SeekerOnboardingPreferences,
} from '../../types/auth';
import type {
  MarketplaceCategory,
  PreferredBhkOption,
  PreferredFurnishingOption,
} from '../../types/property';
import { MARKETPLACE_CATEGORIES, formatInrCompact } from '../../utils/marketplaceHelpers';
import { ALL_AVAILABLE_AMENITIES, BENGALURU_LOCALITIES } from '../../data/initialProperties';

interface SeekerOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplied?: (saved: SeekerOnboardingPreferences) => void;
}

const PURPOSES: Array<{ id: DecisionPurpose; label: string; desc: string }> = [
  { id: 'Rent', label: 'Rent / Lease Home', desc: 'Apartments, villas & PG rentals' },
  { id: 'Buy', label: 'Buy Property', desc: 'Homes, villas & plotted land' },
  { id: 'Invest', label: 'Invest for ROI', desc: 'Rental yield & 5-yr cash flow' },
  { id: 'Commercial Lease', label: 'Commercial Space', desc: 'Offices, retail & industrial' },
];

export const SeekerOnboardingModal: React.FC<SeekerOnboardingModalProps> = ({
  isOpen,
  onClose,
  onApplied,
}) => {
  const { onboardingPreferences, saveOnboardingPreferences } = useAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedCategories, setSelectedCategories] = useState<MarketplaceCategory[]>([
    'Residential Apartments',
  ]);
  const [selectedPurposes, setSelectedPurposes] = useState<DecisionPurpose[]>(['Rent']);
  const [minBudget, setMinBudget] = useState<number>(10000);
  const [maxBudget, setMaxBudget] = useState<number>(60000);
  const [preferredLocalities, setPreferredLocalities] = useState<string[]>(['Koramangala']);
  const [preferredBhk, setPreferredBhk] = useState<PreferredBhkOption>('Any');
  const [preferredFurnishing, setPreferredFurnishing] =
    useState<PreferredFurnishingOption>('Any');
  const [preferredAmenities, setPreferredAmenities] = useState<string[]>([
    'High-Speed WiFi',
    'Power Backup',
  ]);
  const [commutePreference, setCommutePreference] = useState<
    'Metro Priority' | 'Walkable / Short Commute' | 'Flexible'
  >('Metro Priority');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg(null);
    if (onboardingPreferences) {
      if (onboardingPreferences.selectedCategories.length > 0) {
        setSelectedCategories(
          onboardingPreferences.selectedCategories as MarketplaceCategory[]
        );
      }
      if (onboardingPreferences.selectedPurposes.length > 0) {
        setSelectedPurposes(onboardingPreferences.selectedPurposes);
      }
      setMinBudget(onboardingPreferences.minBudget || 0);
      setMaxBudget(onboardingPreferences.maxBudget || 60000);
      if (onboardingPreferences.preferredLocalities.length > 0) {
        setPreferredLocalities(onboardingPreferences.preferredLocalities);
      }
      setPreferredBhk((onboardingPreferences.preferredBhk as PreferredBhkOption) || 'Any');
      setPreferredFurnishing(
        (onboardingPreferences.preferredFurnishing as PreferredFurnishingOption) || 'Any'
      );
      setPreferredAmenities(onboardingPreferences.preferredAmenities || []);
      setCommutePreference(onboardingPreferences.commutePreference || 'Flexible');
    }
  }, [isOpen, onboardingPreferences]);

  if (!isOpen) return null;

  const isBuyOrInvest =
    selectedPurposes.includes('Buy') || selectedPurposes.includes('Invest');

  const toggleCategory = (cat: MarketplaceCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const togglePurpose = (purpose: DecisionPurpose) => {
    setSelectedPurposes((prev) => {
      const next = prev.includes(purpose)
        ? prev.filter((p) => p !== purpose)
        : [...prev, purpose];
      if (
        (next.includes('Buy') || next.includes('Invest')) &&
        maxBudget < 500000
      ) {
        setMinBudget(4000000);
        setMaxBudget(25000000);
      } else if (
        !next.includes('Buy') &&
        !next.includes('Invest') &&
        maxBudget > 1000000
      ) {
        setMinBudget(8000);
        setMaxBudget(60000);
      }
      return next;
    });
  };

  const toggleLocality = (loc: string) => {
    setPreferredLocalities((prev) =>
      prev.includes(loc) ? prev.filter((l) => l !== loc) : [...prev, loc]
    );
  };

  const toggleAmenity = (amenity: string) => {
    setPreferredAmenities((prev) =>
      prev.includes(amenity) ? prev.filter((a) => a !== amenity) : [...prev, amenity]
    );
  };

  const handleSave = async (skipped = false) => {
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    const res = await saveOnboardingPreferences({
      completed: !skipped,
      skipped,
      selectedCategories,
      selectedPurposes: selectedPurposes.length > 0 ? selectedPurposes : ['Rent'],
      minBudget: Math.min(minBudget, maxBudget),
      maxBudget: Math.max(1000, maxBudget),
      preferredLocalities,
      preferredBhk,
      preferredFurnishing,
      preferredAmenities,
      commutePreference,
    });
    setSaving(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    if (res.onboardingPreferences) {
      onApplied?.(res.onboardingPreferences);
    }
    onClose();
  };

  const localityChoices = BENGALURU_LOCALITIES.filter((l) => l !== 'All Localities');

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F2744] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#10B981]/20 text-emerald-300 flex items-center justify-center">
              <Compass className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                Personalize Your CivicRealms Preferences
              </h2>
              <p className="text-[11px] text-slate-300">
                Step {step} of 3 · Tailors Bengaluru search defaults &amp; MCDA scoring
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleSave(true)}
            aria-label="Skip and close onboarding"
            className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Track */}
        <div className="h-1 bg-slate-100">
          <div
            className="h-full bg-[#144234] transition-all duration-300"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-medium">
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Which property types are you exploring?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select one or more categories. You can always browse the full catalog unrestricted.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {MARKETPLACE_CATEGORIES.map((cat) => {
                  const selected = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-[#144234]/8 border-[#144234] text-[#144234] font-semibold'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 shrink-0 opacity-80" />
                        <span>{cat}</span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-[#144234] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  What is your primary goal &amp; budget range?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose Buy, Rent, Invest, or Commercial Lease to calibrate budget defaults.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {PURPOSES.map((p) => {
                  const active = selectedPurposes.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => togglePurpose(p.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-[#144234]/8 border-[#144234] text-[#144234]'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold flex items-center justify-between">
                        <span>{p.label}</span>
                        {active && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    {isBuyOrInvest ? 'Target Acquisition Budget (INR)' : 'Monthly Budget Ceiling (INR)'}
                  </span>
                  <span className="font-mono font-bold text-[#144234]">
                    {formatInrCompact(minBudget)} – {formatInrCompact(maxBudget)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Minimum (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step={isBuyOrInvest ? 500000 : 1000}
                      value={minBudget}
                      onChange={(e) => setMinBudget(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Maximum (₹)</label>
                    <input
                      type="number"
                      min={1000}
                      step={isBuyOrInvest ? 500000 : 1000}
                      value={maxBudget}
                      onChange={(e) =>
                        setMaxBudget(Math.max(1000, Number(e.target.value) || 60000))
                      }
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Preferred Bengaluru Localities &amp; Priorities
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pick corridors, configuration, and must-have amenities.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">
                  Bengaluru Micro-Markets ({preferredLocalities.length} selected)
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {localityChoices.map((loc) => {
                    const active = preferredLocalities.includes(loc);
                    return (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => toggleLocality(loc)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                          active
                            ? 'bg-[#144234] text-white border-[#144234]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {loc}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Preferred BHK</label>
                  <select
                    value={preferredBhk}
                    onChange={(e) => setPreferredBhk(e.target.value as PreferredBhkOption)}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {(['Any', '1 BHK', '2 BHK', '3 BHK', '3+ BHK'] as const).map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Furnishing</label>
                  <select
                    value={preferredFurnishing}
                    onChange={(e) =>
                      setPreferredFurnishing(e.target.value as PreferredFurnishingOption)
                    }
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {(['Any', 'Furnished', 'Semi-Furnished', 'Unfurnished'] as const).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 flex items-center gap-1">
                    <Train className="w-3.5 h-3.5 text-[#144234]" />
                    <span>Commute Mode</span>
                  </label>
                  <select
                    value={commutePreference}
                    onChange={(e) => setCommutePreference(e.target.value as any)}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Metro Priority">Metro Priority</option>
                    <option value="Walkable / Short Commute">Walkable / Short Commute</option>
                    <option value="Flexible">Flexible</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">
                  Priority Amenities ({preferredAmenities.length} selected)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-32 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {ALL_AVAILABLE_AMENITIES.slice(0, 15).map((amenity) => {
                    const checked = preferredAmenities.includes(amenity);
                    return (
                      <label
                        key={amenity}
                        className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAmenity(amenity)}
                          className="rounded accent-[#144234]"
                        />
                        <span className="truncate">{amenity}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={saving}
            className="text-slate-500 hover:text-slate-800 font-medium"
          >
            Skip for now
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="px-4 py-2 rounded-lg bg-[#144234] hover:bg-[#1B5441] text-white font-semibold flex items-center gap-1"
              >
                <span>Next Step</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
