import React, { useState, useMemo } from 'react';
import { Property, RecommendationPreferences } from '../types/property';
import { AnalyticsCharts } from '../components/analytics/AnalyticsCharts';
import { rankProperties } from '../utils/recommendationEngine';
import {
  getAvailableLocalityOptions,
  propertyMatchesLocality,
} from '../utils/amenities';
import { getDatasetCounts, getPropertySourceInfo } from '../utils/propertySource';
import { CurrentMarketPanel } from '../components/common/CurrentMarketPanel';
import { 
  BarChart3, 
  Building2, 
  GraduationCap, 
  Home, 
  Briefcase, 
  TrendingUp, 
  CheckCircle,
  Filter,
  ShieldCheck
} from 'lucide-react';

interface AnalyticsPageProps {
  properties: Property[];
  preferences: RecommendationPreferences;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({ properties, preferences }) => {
  const [selectedLocality, setSelectedLocality] = useState('All Localities');

  const availableLocalities = useMemo(
    () => getAvailableLocalityOptions(properties),
    [properties]
  );

  // Filter properties if locality is chosen
  const activeProperties = useMemo(() => {
    if (selectedLocality === 'All Localities') return properties;
    return properties.filter(p => propertyMatchesLocality(p, selectedLocality));
  }, [properties, selectedLocality]);

  // Dynamic recommendations for active properties
  const activeRecommendations = useMemo(() => {
    return rankProperties(activeProperties, preferences);
  }, [activeProperties, preferences]);

  // Summary Metrics
  const totalCount = activeProperties.length;
  const studentCount = activeProperties.filter(p => p.category === 'Student PG').length;
  const residentialCount = activeProperties.filter(p => p.category === 'Residential').length;
  const commercialCount = activeProperties.filter(p => p.category === 'Commercial').length;

  const avgRent = totalCount > 0 
    ? Math.round(activeProperties.reduce((acc, p) => acc + p.rent, 0) / totalCount)
    : 0;

  const measuredCommunityProperties = useMemo(
    () =>
      activeProperties.filter(
        p => !getPropertySourceInfo(p).communityDataUnknown && p.communityScore > 0
      ),
    [activeProperties]
  );

  const avgCommunityScore =
    measuredCommunityProperties.length > 0
      ? (
          measuredCommunityProperties.reduce((acc, p) => acc + p.communityScore, 0) /
          measuredCommunityProperties.length
        ).toFixed(1)
      : 'N/A';

  const datasetCounts = useMemo(
    () => getDatasetCounts(activeProperties),
    [activeProperties]
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 pb-16">
      
      {/* Top Header & Locality Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#144234]" />
            <span>Decision Analytics & Urban Market Metrics</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Aggregated statistical distributions, category market shares, and multi-criteria suitability distributions
          </p>
        </div>

        {/* Locality Filter for Dynamic Re-rendering */}
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-xs text-slate-600 font-medium">Filter by Locality:</span>
          <select
            value={selectedLocality}
            onChange={(e) => setSelectedLocality(e.target.value)}
            className="text-xs p-2 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-[#144234]"
          >
            {availableLocalities.map(loc => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        
        {/* Total Properties */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">Total Listings</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {totalCount}
          </div>
          <div className="text-[10px] text-slate-500">
            {selectedLocality === 'All Localities' ? 'Bengaluru Catalog' : selectedLocality}
          </div>
        </div>

        {/* Student PG */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-emerald-700 uppercase font-semibold flex items-center gap-1">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Student PG</span>
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {studentCount}
          </div>
          <div className="text-[10px] text-slate-500">
            {totalCount > 0 ? `${((studentCount / totalCount) * 100).toFixed(0)}% of total` : '0%'}
          </div>
        </div>

        {/* Residential */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-[#144234] uppercase font-semibold flex items-center gap-1">
            <Home className="w-3.5 h-3.5" />
            <span>Residential</span>
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {residentialCount}
          </div>
          <div className="text-[10px] text-slate-500">
            {totalCount > 0 ? `${((residentialCount / totalCount) * 100).toFixed(0)}% of total` : '0%'}
          </div>
        </div>

        {/* Commercial */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-teal-700 uppercase font-semibold flex items-center gap-1">
            <Briefcase className="w-3.5 h-3.5" />
            <span>Commercial</span>
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {commercialCount}
          </div>
          <div className="text-[10px] text-slate-500">
            {totalCount > 0 ? `${((commercialCount / totalCount) * 100).toFixed(0)}% of total` : '0%'}
          </div>
        </div>

        {/* Avg Rent */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">Average Rent</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#144234]">
            ₹{avgRent.toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500">Per month blended</div>
        </div>

        {/* Community Score */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">Avg Livability</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#144234]">
            {avgCommunityScore}
            {avgCommunityScore !== 'N/A' && (
              <span className="text-xs text-slate-400 font-sans">/100</span>
            )}
          </div>
          <div className="text-[10px] text-slate-500">
            Measured ({measuredCommunityProperties.length}/{totalCount})
          </div>
        </div>

      </div>

      {/* 6 Reactive Chart.js Charts Grid */}
      <AnalyticsCharts
        properties={activeProperties}
        recommendations={activeRecommendations}
      />

      {/* Current Bengaluru Rental Market Benchmarks */}
      <CurrentMarketPanel defaultLocality={selectedLocality} />

      {/* Dataset Summary Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Micro-Market Dataset Overview</h3>
            <p className="text-xs text-slate-500">
              Tabular snapshot with explicit data source provenance ({datasetCounts.sampleCount} Sample · {datasetCounts.verifiedCount} Verified · {datasetCounts.pendingCount} Pending)
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 font-medium">
            {activeProperties.length} records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-400 font-semibold uppercase text-[11px] bg-slate-50/60">
                <th className="py-2.5 px-3">Property</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Locality</th>
                <th className="py-2.5 px-3">Monthly Rent</th>
                <th className="py-2.5 px-3">Transit Hub</th>
                <th className="py-2.5 px-3">Community Score</th>
                <th className="py-2.5 px-3">Data Source & Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeProperties.map(p => {
                const sourceInfo = getPropertySourceInfo(p);
                const updatedDate = sourceInfo.lastUpdatedAt
                  ? new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '';
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{p.name}</td>
                    <td className="py-2.5 px-3 text-slate-600">{p.category}</td>
                    <td className="py-2.5 px-3 text-slate-600">{p.locality}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-[#144234]">
                      ₹{p.rent.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {Number.isFinite(p.distance) && p.distance >= 0
                        ? `${p.distance} km to ${p.nearestHub || 'Local Hub'}`
                        : p.nearestHub
                          ? `${p.nearestHub} (Distance not verified)`
                          : 'Hub distance not verified'}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-700">
                      {sourceInfo.communityDataUnknown ? (
                        <span className="text-amber-800 font-semibold">Unknown</span>
                      ) : (
                        `${p.communityScore}/100`
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={`inline-block w-fit text-[10px] font-semibold px-2 py-0.5 rounded border ${
                            sourceInfo.verificationTone === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : sourceInfo.verificationTone === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {sourceInfo.badgeLabel}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {sourceInfo.sourceLabel}{updatedDate ? ` · ${updatedDate}` : ''}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
