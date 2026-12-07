/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Compass,
  Calculator,
  ArrowUpRight,
  MapPin,
  Database,
  CheckCircle2,
} from 'lucide-react';
import type { MarketplaceCategory, Property, TransactionType } from '../types/property';
import {
  MARKETPLACE_CATEGORIES,
  getDisplayPriceInfo,
  getPropertyVirtualTour,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from '../utils/marketplaceHelpers';
import { isApprovedPublicProperty, isHistoricalDatasetProperty } from '../utils/propertySource';
import { PanoramaViewer } from '../components/virtual/PanoramaViewer';

interface VirtualToursPageProps {
  properties: Property[];
  onSelectProperty: (prop: Property) => void;
  onOpenIntelligence?: (prop: Property) => void;
}

export const VirtualToursPage: React.FC<VirtualToursPageProps> = ({
  properties,
  onSelectProperty,
  onOpenIntelligence,
}) => {
  const publicProperties = useMemo(
    () =>
      properties.filter(
        (p) => isApprovedPublicProperty(p) && !isHistoricalDatasetProperty(p)
      ),
    [properties]
  );

  const [categoryFilter, setCategoryFilter] = useState<MarketplaceCategory | 'All'>('All');
  const [txFilter, setTxFilter] = useState<TransactionType | 'All'>('All');

  const filtered = useMemo(() => {
    return publicProperties.filter((p) => {
      if (categoryFilter !== 'All' && resolveMarketplaceCategory(p) !== categoryFilter) {
        return false;
      }
      if (txFilter !== 'All' && resolveTransactionType(p) !== txFilter) {
        return false;
      }
      return true;
    });
  }, [publicProperties, categoryFilter, txFilter]);

  const [selectedId, setSelectedId] = useState<string>('');
  const activeProperty =
    filtered.find((p) => p.id === selectedId) || filtered[0] || publicProperties[0] || null;

  const tourSpec = activeProperty ? getPropertyVirtualTour(activeProperty) : null;
  const priceInfo = activeProperty ? getDisplayPriceInfo(activeProperty) : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#144234]">
            <Compass className="w-3.5 h-3.5" />
            <span>Interactive 360° &amp; Photo Walk-Through Studio</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
            Virtual Property Tours Showcase
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Drag to inspect panoramic rooms, courtyard views, co-living suites, and office spaces. Sample media is labelled transparently.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(['All', 'Rent', 'Buy'] as const).map((tx) => (
              <button
                key={tx}
                type="button"
                onClick={() => setTxFilter(tx)}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                  txFilter === tx
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as MarketplaceCategory | 'All')}
            className="p-2 rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
          >
            <option value="All">All 7 Marketplace Categories</option>
            {MARKETPLACE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split Stage */}
      {activeProperty && tourSpec && priceInfo ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Interactive Viewer (Left 8 cols) */}
          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="text-[11px] font-semibold text-[#144234]">
                  {priceInfo.transactionType} · {resolveMarketplaceCategory(activeProperty)} ·{' '}
                  {activeProperty.locality}
                </div>
                <h2 className="text-lg font-bold text-slate-900">{activeProperty.name}</h2>
              </div>

              <div className="text-left sm:text-right">
                <div className="font-mono text-lg font-bold text-[#144234] tabular-nums">
                  {priceInfo.formattedPrimary}
                  <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                    {priceInfo.unitLabel}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  {activeProperty.specs.areaSqFt.toLocaleString('en-IN')} sq.ft · {priceInfo.pricePerSqFtLabel}
                </div>
              </div>
            </div>

            <PanoramaViewer
              tour={tourSpec}
              propertyName={activeProperty.name}
              heightClass="h-80 sm:h-[420px]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                <Database className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {tourSpec.isSampleMedia
                    ? 'This tour displays Demonstration Tour (Sample Media) for showcase evaluation.'
                    : 'Owner-Submitted Media (Unverified) — verify physical site before commitment.'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onOpenIntelligence && (
                  <button
                    type="button"
                    onClick={() => onOpenIntelligence(activeProperty)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1.5"
                  >
                    <Calculator className="w-3.5 h-3.5 text-[#144234]" />
                    <span>ROI &amp; EMI Guide</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectProperty(activeProperty)}
                  className="px-4 py-2 rounded-lg bg-[#144234] hover:bg-[#1B5441] text-white font-semibold flex items-center gap-1.5"
                >
                  <span>Full Property Profile</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Tour Property Queue (Right 4 cols) */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Available Tours ({filtered.length})
              </h3>
              <span className="text-[11px] text-slate-400">Select to launch</span>
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filtered.map((prop) => {
                const info = getDisplayPriceInfo(prop);
                const tour = getPropertyVirtualTour(prop);
                const isSelected = activeProperty.id === prop.id;
                return (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => setSelectedId(prop.id)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                      isSelected
                        ? 'bg-[#144234]/8 border-[#144234] shadow-2xs'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <img
                      src={tour.scenes[0]?.imageUrl || prop.imageUrl}
                      alt={prop.name}
                      onError={(e) => {
                        e.currentTarget.src = '/images/fallback_property.svg';
                      }}
                      className="w-16 h-12 rounded-lg object-cover shrink-0 bg-slate-100"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                        <span className="truncate">{prop.name}</span>
                        {isSelected && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#144234] shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {prop.locality} · {info.transactionType}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-0.5">
                        <span className="font-mono font-semibold text-[#144234]">
                          {info.formattedPrimary}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {tour.hasPanorama ? '360° Ready' : 'Gallery'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          No published listings match the selected tour filters.
        </div>
      )}
    </div>
  );
};
