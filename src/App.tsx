/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  MarketplaceCategory,
  Property,
  PropertyCategory,
  RecommendationPreferences,
  RecommendationResult,
} from './types/property';
import { MARKETPLACE_CATEGORIES } from './utils/marketplaceHelpers';
import { useAuth } from './context/AuthContext';
import { derivePreferencesFromUser } from './utils/profilePreferences';
import { AlertTriangle, X } from 'lucide-react';
import type { SeekerOnboardingPreferences } from './types/auth';
import {
  DEFAULT_PREFERENCES,
  getStoredProperties,
  getStoredPreferences,
  getCompareIds,
  saveCompareIds,
  saveStoredPreferences,
  fetchPublicPropertiesWithStatus,
  getFullMarketplaceFallbackProperties,
  recordPropertyViewViaApi,
} from './utils/storage';
import { calculatePropertySuitability } from './utils/recommendationEngine';
import { Navbar } from './components/layout/Navbar';
import { PropertyModal } from './components/common/PropertyModal';
import { CompareBar } from './components/common/CompareBar';
import { ProtectedView } from './components/auth/ProtectedView';
import { SeekerOnboardingModal } from './components/onboarding/SeekerOnboardingModal';

// Pages
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { RecommendationPage } from './pages/RecommendationPage';
import { ComparePage } from './pages/ComparePage';
import { MapPage } from './pages/MapPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { HistoricalInsightsPage } from './pages/HistoricalInsightsPage';
import { ManagementPage } from './pages/ManagementPage';
import { AuthPage } from './pages/AuthPage';
import { ProfilePage } from './pages/ProfilePage';
import { VirtualToursPage } from './pages/VirtualToursPage';
import { PropertyIntelligencePage } from './pages/PropertyIntelligencePage';

export default function App() {
  const {
    user,
    isLoading: authLoading,
    onboardingPreferences,
    savedPropertyIds,
    saveRecommendationPreferences,
    toggleSavedProperty,
  } = useAuth();
  const [activeTab, setActiveTab] = useState<string>('home');
  const [properties, setProperties] = useState<Property[]>(getFullMarketplaceFallbackProperties);
  const [preferences, setPreferences] = useState<RecommendationPreferences>(getStoredPreferences);
  const [compareIds, setCompareIds] = useState<string[]>(getCompareIds);
  const [searchLocalityPreset, setSearchLocalityPreset] = useState<string | undefined>(undefined);
  const [searchCategoryPreset, setSearchCategoryPreset] = useState<
    PropertyCategory | 'All' | undefined
  >(undefined);

  // Modal inspection & onboarding state
  const [modalProperty, setModalProperty] = useState<Property | null>(null);
  const [modalSuitability, setModalSuitability] = useState<RecommendationResult | null>(null);
  const [mapTargetProperty, setMapTargetProperty] = useState<Property | null>(null);
  const [intelligenceTargetProperty, setIntelligenceTargetProperty] =
    useState<Property | null>(null);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null);
  const isRefreshingPropsRef = useRef(false);
  const hydratedUserIdRef = useRef<string | null>(null);
  const preferencesRef = useRef<RecommendationPreferences>(preferences);
  preferencesRef.current = preferences;

  const refreshPublicProperties = useCallback(async () => {
    if (isRefreshingPropsRef.current) return;
    isRefreshingPropsRef.current = true;
    try {
      const result = await fetchPublicPropertiesWithStatus({
        fallbackProperties: getFullMarketplaceFallbackProperties(),
      });
      setProperties(result.properties);
      setCatalogWarning(result.warning);
    } finally {
      isRefreshingPropsRef.current = false;
    }
  }, []);

  // Hydrate per-user saved recommendation preferences on session restore / sign-in without overwriting
  // customized preferences with generic persona defaults. Isolate guest vs signed-in preferences cleanly.
  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      if (hydratedUserIdRef.current !== null) {
        hydratedUserIdRef.current = null;
        setPreferences(getStoredPreferences());
      }
      setSearchLocalityPreset(undefined);
      setSearchCategoryPreset(undefined);
      return;
    }

    const isNewUserSession = hydratedUserIdRef.current !== user.id;
    hydratedUserIdRef.current = user.id;

    if (user.recommendationPreferences) {
      setPreferences(user.recommendationPreferences);
      return;
    }

    if (
      isNewUserSession &&
      user.onboardingPreferences &&
      user.onboardingPreferences.completed &&
      !user.onboardingPreferences.skipped
    ) {
      const onboarding = user.onboardingPreferences;
      const inferredCategory: PropertyCategory | 'All' =
        onboarding.selectedCategories.includes('PG & Co-Living')
          ? 'Student PG'
          : onboarding.selectedCategories.some(
                (c) =>
                  c === 'Commercial Office Spaces' ||
                  c === 'Shops & Retail Spaces' ||
                  c === 'Industrial Properties'
              )
            ? 'Commercial'
            : onboarding.selectedCategories.length > 0
              ? 'Residential'
              : 'All';
      const firstSelectedSeg = onboarding.selectedCategories.find((c): c is MarketplaceCategory =>
        (MARKETPLACE_CATEGORIES as readonly string[]).includes(c)
      );
      setPreferences({
        ...DEFAULT_PREFERENCES,
        targetLocality: onboarding.preferredLocalities[0] || DEFAULT_PREFERENCES.targetLocality,
        preferredCategory: inferredCategory,
        preferredMarketplaceCategory: firstSelectedSeg || 'All',
        preferredTransactionType: onboarding.selectedPurposes.includes('Buy')
          ? 'Buy'
          : onboarding.selectedPurposes.includes('Rent')
            ? 'Rent'
            : 'All',
        minBudget: Number(onboarding.minBudget) || 0,
        maxBudget: Number(onboarding.maxBudget) || DEFAULT_PREFERENCES.maxBudget,
        preferredBhk: (onboarding.preferredBhk as RecommendationPreferences['preferredBhk']) || 'Any',
        preferredFurnishing:
          (onboarding.preferredFurnishing as RecommendationPreferences['preferredFurnishing']) ||
          'Any',
        requiredAmenities:
          onboarding.preferredAmenities.length > 0
            ? onboarding.preferredAmenities
            : DEFAULT_PREFERENCES.requiredAmenities,
      });
      return;
    }

    if (isNewUserSession) {
      setPreferences(derivePreferencesFromUser(user, DEFAULT_PREFERENCES));
    }
  }, [
    authLoading,
    user?.id,
    user?.recommendationPreferences,
    user?.onboardingPreferences,
    user?.persona,
    user?.preferredLocality,
  ]);

  // If authenticated user lands on auth tab (e.g. session restore or browser nav), route to main explorer (or management portal for owner/admin)
  useEffect(() => {
    if (!authLoading && user && activeTab === 'auth') {
      setActiveTab(user.role === 'owner' || user.role === 'admin' ? 'manage' : 'home');
    }
  }, [authLoading, user, activeTab]);

  // Load approved, published properties from backend + synchronize custom events
  useEffect(() => {
    refreshPublicProperties();

    const handlePropsUpdated = (e: any) => {
      setProperties(e.detail || getStoredProperties());
    };
    const handlePrefsUpdated = (e: any) => {
      setPreferences(e.detail || getStoredPreferences());
    };
    const handleCompareUpdated = (e: any) => {
      setCompareIds(e.detail || getCompareIds());
    };

    window.addEventListener('properties-updated', handlePropsUpdated);
    window.addEventListener('preferences-updated', handlePrefsUpdated);
    window.addEventListener('compare-updated', handleCompareUpdated);

    return () => {
      window.removeEventListener('properties-updated', handlePropsUpdated);
      window.removeEventListener('preferences-updated', handlePrefsUpdated);
      window.removeEventListener('compare-updated', handleCompareUpdated);
    };
  }, [refreshPublicProperties]);

  // Comparison Handlers
  const handleToggleCompare = (id: string) => {
    setCompareIds(prev => {
      let next: string[];
      if (prev.includes(id)) {
        next = prev.filter(i => i !== id);
      } else {
        if (prev.length >= 4) {
          return prev;
        }
        next = [...prev, id];
      }
      saveCompareIds(next);
      return next;
    });
  };

  const handleRemoveFromCompare = (id: string) => {
    const next = compareIds.filter(i => i !== id);
    setCompareIds(next);
    saveCompareIds(next);
  };

  const handleClearCompare = () => {
    setCompareIds([]);
    saveCompareIds([]);
  };

  const handleOpenPropertyModal = (prop: Property, recResult?: RecommendationResult) => {
    setModalProperty(prop);
    void recordPropertyViewViaApi(prop.id);
    if (recResult) {
      setModalSuitability(recResult);
    } else {
      // Calculate suitability on the fly with active preferences
      setModalSuitability(calculatePropertySuitability(prop, preferences));
    }
  };

  const handleOpenIntelligence = (prop: Property) => {
    setIntelligenceTargetProperty(prop);
    setModalProperty(null);
    setActiveTab('intelligence');
  };

  const handleOnboardingApplied = (saved: SeekerOnboardingPreferences) => {
    const inferredCategory: PropertyCategory | 'All' = saved.selectedCategories.includes(
      'PG & Co-Living'
    )
      ? 'Student PG'
      : saved.selectedCategories.some(
            (c) =>
              c === 'Commercial Office Spaces' ||
              c === 'Shops & Retail Spaces' ||
              c === 'Industrial Properties'
          )
        ? 'Commercial'
        : saved.selectedCategories.length > 0
          ? 'Residential'
          : preferences.preferredCategory;

    const firstSelectedSeg = saved.selectedCategories.find((c): c is MarketplaceCategory =>
      (MARKETPLACE_CATEGORIES as readonly string[]).includes(c)
    );

    const nextPrefs: RecommendationPreferences = {
      ...preferencesRef.current,
      targetLocality: saved.preferredLocalities[0] || preferencesRef.current.targetLocality,
      preferredCategory: inferredCategory,
      preferredMarketplaceCategory: firstSelectedSeg || 'All',
      preferredTransactionType: saved.selectedPurposes.includes('Buy')
        ? 'Buy'
        : saved.selectedPurposes.includes('Rent')
          ? 'Rent'
          : 'All',
      minBudget: Number(saved.minBudget) || 0,
      maxBudget: Number(saved.maxBudget) || preferencesRef.current.maxBudget,
      preferredBhk: (saved.preferredBhk as RecommendationPreferences['preferredBhk']) || 'Any',
      preferredFurnishing:
        (saved.preferredFurnishing as RecommendationPreferences['preferredFurnishing']) || 'Any',
      requiredAmenities:
        saved.preferredAmenities.length > 0
          ? saved.preferredAmenities
          : preferencesRef.current.requiredAmenities,
    };
    setPreferences(nextPrefs);
    if (user) {
      void saveRecommendationPreferences(nextPrefs);
    } else {
      saveStoredPreferences(nextPrefs);
    }
  };

  const handleOpenOnMap = (prop: Property) => {
    setMapTargetProperty({ ...prop });
    setActiveTab('map');
  };

  const handleOpenSearchForLocality = (locality: string) => {
    setSearchLocalityPreset(locality || 'All Localities');
    setSearchCategoryPreset('All');
    setActiveTab('search');
  };

  const handleOpenSearchWithFilters = (opts: {
    locality?: string;
    category?: PropertyCategory | 'All';
  }) => {
    setSearchLocalityPreset(opts.locality || 'All Localities');
    setSearchCategoryPreset(opts.category || 'All');
    setActiveTab('search');
  };

  // Properties currently queued in compare
  const comparedPropertiesList = properties.filter(p => compareIds.includes(p.id));

  return (
    <div className="min-h-screen bg-[#F8FAF9] text-slate-900 flex flex-col font-sans selection:bg-[#144234]/15 selection:text-[#144234]">
      {/* Primary Top Bar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        compareCount={compareIds.length}
      />

      {/* Main Content Area */}
      <main className="flex-1 pt-6">
        {catalogWarning && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-4">
            <div
              role="status"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start justify-between gap-3 shadow-2xs"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Backend Catalog Sync Warning</div>
                  <p className="text-amber-900/90 leading-relaxed">{catalogWarning}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void refreshPublicProperties()}
                  className="px-2.5 py-1 rounded-lg bg-amber-900/10 hover:bg-amber-900/15 font-semibold text-amber-950 transition-colors"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogWarning(null)}
                  aria-label="Dismiss warning"
                  className="p-1 text-amber-800 hover:text-amber-950 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
        {activeTab === 'home' && (
          <HomePage
            properties={properties}
            user={user}
            onboardingPreferences={onboardingPreferences}
            savedPropertyIds={savedPropertyIds}
            onToggleSave={(id) => void toggleSavedProperty(id)}
            onOpenOnboarding={() => setOnboardingModalOpen(true)}
            onNavigate={setActiveTab}
            onOpenSearchForLocality={handleOpenSearchForLocality}
            onOpenSearchWithFilters={handleOpenSearchWithFilters}
            onSelectProperty={handleOpenPropertyModal}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
          />
        )}

        {activeTab === 'search' && (
          <SearchPage
            properties={properties}
            onSelectProperty={handleOpenPropertyModal}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            savedPropertyIds={savedPropertyIds}
            onToggleSave={(id) => void toggleSavedProperty(id)}
            initialLocality={searchLocalityPreset}
            onClearLocalityPreset={() => setSearchLocalityPreset(undefined)}
            initialCategory={searchCategoryPreset}
            onClearCategoryPreset={() => setSearchCategoryPreset(undefined)}
            preferences={preferences}
            onOpenCompare={() => setActiveTab('compare')}
          />
        )}

        {activeTab === 'recommend' && (
          <RecommendationPage
            properties={properties}
            preferences={preferences}
            isAuthenticated={Boolean(user)}
            onUpdatePreferences={(newPrefs) => {
              setPreferences(newPrefs);
              if (!user) {
                saveStoredPreferences(newPrefs);
              }
            }}
            onSavePreferences={user ? saveRecommendationPreferences : undefined}
            onSelectProperty={handleOpenPropertyModal}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
            savedPropertyIds={savedPropertyIds}
            onToggleSave={(id) => void toggleSavedProperty(id)}
          />
        )}

        {activeTab === 'tours' && (
          <VirtualToursPage
            properties={properties}
            onSelectProperty={handleOpenPropertyModal}
            onOpenIntelligence={handleOpenIntelligence}
          />
        )}

        {activeTab === 'intelligence' && (
          <PropertyIntelligencePage
            properties={properties}
            selectedProperty={intelligenceTargetProperty}
            onSelectProperty={handleOpenPropertyModal}
          />
        )}

        {activeTab === 'compare' && (
          <ComparePage
            properties={properties}
            compareIds={compareIds}
            onRemoveFromCompare={handleRemoveFromCompare}
            onClearCompare={handleClearCompare}
            onAddToCompare={handleToggleCompare}
            preferences={preferences}
            onSelectProperty={handleOpenPropertyModal}
          />
        )}

        {activeTab === 'map' && (
          <MapPage
            properties={properties}
            onSelectProperty={handleOpenPropertyModal}
            selectedProperty={mapTargetProperty}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsPage
            properties={properties}
            preferences={preferences}
          />
        )}

        {activeTab === 'historical' && (
          <HistoricalInsightsPage />
        )}

        {activeTab === 'manage' && (
          <ProtectedView
            allowedRoles={['owner', 'admin']}
            sectionName="Property Data Management"
            sectionDescription="Creating, editing, verifying, or deleting property listings is restricted to verified Property Owners/Agents and Platform Admins."
            onNavigate={setActiveTab}
          >
            <ManagementPage
              properties={properties}
              onPropertiesChanged={setProperties}
              onPublicPropertiesRefresh={refreshPublicProperties}
              onSelectProperty={handleOpenPropertyModal}
            />
          </ProtectedView>
        )}

        {activeTab === 'auth' && (
          <AuthPage onNavigate={setActiveTab} />
        )}

        {activeTab === 'profile' && (
          <ProtectedView
            allowedRoles={['user', 'owner', 'admin']}
            sectionName="User Profile & Account Settings"
            sectionDescription="Sign in to view and manage your CivicRealms BLR profile, Bengaluru locality preferences, and password settings."
            onNavigate={setActiveTab}
          >
            <ProfilePage
              onNavigate={setActiveTab}
              properties={properties}
              preferences={preferences}
              onSelectProperty={handleOpenPropertyModal}
              compareIds={compareIds}
              onToggleCompare={handleToggleCompare}
              onOpenSearchForLocality={handleOpenSearchForLocality}
              onOpenSearchWithFilters={handleOpenSearchWithFilters}
              onPreferencesSynced={(nextPrefs) => {
                setPreferences(nextPrefs);
                if (user) {
                  void saveRecommendationPreferences(nextPrefs);
                } else {
                  saveStoredPreferences(nextPrefs);
                }
              }}
              onOpenOnboarding={() => setOnboardingModalOpen(true)}
            />
          </ProtectedView>
        )}
      </main>

      {/* Sticky Bottom Compare Bar */}
      <CompareBar
        compareProperties={comparedPropertiesList}
        onRemove={handleRemoveFromCompare}
        onClear={handleClearCompare}
        onOpenCompare={() => setActiveTab('compare')}
      />

      {/* Property Details Modal */}
      <PropertyModal
        property={modalProperty}
        onClose={() => setModalProperty(null)}
        isCompared={modalProperty ? compareIds.includes(modalProperty.id) : false}
        onToggleCompare={modalProperty ? () => handleToggleCompare(modalProperty.id) : undefined}
        suitabilityData={modalSuitability}
        onOpenMap={handleOpenOnMap}
        onOpenIntelligence={handleOpenIntelligence}
      />

      {/* Seeker Onboarding Wizard Modal */}
      <SeekerOnboardingModal
        isOpen={onboardingModalOpen}
        onClose={() => setOnboardingModalOpen(false)}
        onApplied={handleOnboardingApplied}
      />

      {/* Global Academic Project Footer */}
      <footer className="bg-white border-t border-slate-200 mt-auto py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <div className="space-y-1 text-center md:text-left">
              <div className="font-semibold text-slate-800">
                Community-Centric Real Estate Recommendation and Decision Support System
              </div>
              <p className="text-slate-400">
                Department of Computer Science & Engineering · Multi-Criteria Decision Analysis (MCDA) Prototype
              </p>
            </div>

            <div className="flex items-center gap-4 text-slate-400">
              <span>Bengaluru Urban Corridor Dataset</span>
              <span>·</span>
              <button 
                onClick={() => setActiveTab('manage')}
                className="hover:text-slate-700 underline"
              >
                Reset Demo Data
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
