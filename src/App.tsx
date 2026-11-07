/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Property, RecommendationPreferences, RecommendationResult } from './types/property';
import { 
  getStoredProperties, 
  getStoredPreferences, 
  getCompareIds, 
  saveCompareIds, 
  saveStoredPreferences 
} from './utils/storage';
import { calculatePropertySuitability } from './utils/recommendationEngine';
import { Navbar } from './components/layout/Navbar';
import { PropertyModal } from './components/common/PropertyModal';
import { CompareBar } from './components/common/CompareBar';

// Pages
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { RecommendationPage } from './pages/RecommendationPage';
import { ComparePage } from './pages/ComparePage';
import { MapPage } from './pages/MapPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ManagementPage } from './pages/ManagementPage';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('home');
  const [properties, setProperties] = useState<Property[]>(getStoredProperties);
  const [preferences, setPreferences] = useState<RecommendationPreferences>(getStoredPreferences);
  const [compareIds, setCompareIds] = useState<string[]>(getCompareIds);

  // Modal inspection state
  const [modalProperty, setModalProperty] = useState<Property | null>(null);
  const [modalSuitability, setModalSuitability] = useState<RecommendationResult | null>(null);
  const [mapTargetProperty, setMapTargetProperty] = useState<Property | null>(null);

  // Synchronize state with storage custom events
  useEffect(() => {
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
  }, []);

  // Comparison Handlers
  const handleToggleCompare = (id: string) => {
    setCompareIds(prev => {
      let next: string[];
      if (prev.includes(id)) {
        next = prev.filter(i => i !== id);
      } else {
        if (prev.length >= 4) {
          alert('You can compare a maximum of 4 properties simultaneously.');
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
    setMapTargetProperty(prop);
    setActiveTab('map');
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
            onNavigate={setActiveTab}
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

        {activeTab === 'manage' && (
          <ManagementPage
            properties={properties}
            onPropertiesChanged={setProperties}
            onSelectProperty={handleOpenPropertyModal}
          />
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
