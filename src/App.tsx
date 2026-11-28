/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Property,
  PropertyCategory,
  RecommendationPreferences,
  RecommendationResult,
} from './types/property';
import { useAuth } from './context/AuthContext';
import { derivePreferencesFromUser } from './utils/profilePreferences';
import { 
  getStoredProperties, 
  getStoredPreferences, 
  getCompareIds, 
  saveCompareIds, 
  saveStoredPreferences,
  fetchPublicPropertiesFromApi
} from './utils/storage';
import { calculatePropertySuitability } from './utils/recommendationEngine';
import { Navbar } from './components/layout/Navbar';
import { PropertyModal } from './components/common/PropertyModal';
import { CompareBar } from './components/common/CompareBar';
import { ProtectedView } from './components/auth/ProtectedView';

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

export default function App() {
  const { user, isLoading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<string>('home');
  const [properties, setProperties] = useState<Property[]>(getStoredProperties);
  const [preferences, setPreferences] = useState<RecommendationPreferences>(getStoredPreferences);
  const [compareIds, setCompareIds] = useState<string[]>(getCompareIds);
  const [searchLocalityPreset, setSearchLocalityPreset] = useState<string | undefined>(undefined);
  const [searchCategoryPreset, setSearchCategoryPreset] = useState<
    PropertyCategory | 'All' | undefined
  >(undefined);

  // Modal inspection state
  const [modalProperty, setModalProperty] = useState<Property | null>(null);
  const [modalSuitability, setModalSuitability] = useState<RecommendationResult | null>(null);
  const [mapTargetProperty, setMapTargetProperty] = useState<Property | null>(null);
  const preferencesRef = useRef<RecommendationPreferences>(preferences);
  preferencesRef.current = preferences;

  const refreshPublicProperties = useCallback(async () => {
    try {
      const latest = await fetchPublicPropertiesFromApi();
      setProperties(latest);
    } catch {
      // Fall back to local cache if backend unavailable
      setProperties(getStoredProperties());
    }
  }, []);

  // Automatically sync signed-in user's persona & preferred locality into MCDA preferences
  useEffect(() => {
    if (!user) {
      setSearchLocalityPreset(undefined);
      setSearchCategoryPreset(undefined);
      return;
    }
    const derived = derivePreferencesFromUser(user, preferencesRef.current);
    setPreferences(derived);
    saveStoredPreferences(derived);
  }, [user?.id, user?.persona, user?.preferredLocality]);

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
    if (recResult) {
      setModalSuitability(recResult);
    } else {
      // Calculate suitability on the fly with active preferences
      setModalSuitability(calculatePropertySuitability(prop, preferences));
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
        {activeTab === 'home' && (
          <HomePage
            properties={properties}
            user={user}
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
            initialLocality={searchLocalityPreset}
            onClearLocalityPreset={() => setSearchLocalityPreset(undefined)}
            initialCategory={searchCategoryPreset}
            onClearCategoryPreset={() => setSearchCategoryPreset(undefined)}
          />
        )}

        {activeTab === 'recommend' && (
          <RecommendationPage
            properties={properties}
            preferences={preferences}
            onUpdatePreferences={(newPrefs) => {
              setPreferences(newPrefs);
              saveStoredPreferences(newPrefs);
            }}
            onSelectProperty={handleOpenPropertyModal}
            compareIds={compareIds}
            onToggleCompare={handleToggleCompare}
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
                saveStoredPreferences(nextPrefs);
              }}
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
