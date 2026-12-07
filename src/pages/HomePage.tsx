import React, { useState } from 'react';
import { Property, PropertyCategory } from '../types/property';
import type { SeekerOnboardingPreferences, UserProfile } from '../types/auth';
import { PropertyCard } from '../components/common/PropertyCard';
import { getDatasetCounts } from '../utils/propertySource';
import { MARKETPLACE_CATEGORIES, resolveTransactionType } from '../utils/marketplaceHelpers';
import { 
  Search, 
  Sparkles, 
  MapPin, 
  GitCompare, 
  ShieldCheck, 
  Calculator, 
  Layers, 
  ArrowRight,
  TrendingUp,
  GraduationCap,
  Home,
  Briefcase,
  History,
  User as UserIcon,
  Compass,
  Bookmark,
  SlidersHorizontal
} from 'lucide-react';

interface HomePageProps {
  properties: Property[];
  user?: UserProfile | null;
  onboardingPreferences?: SeekerOnboardingPreferences | null;
  savedPropertyIds?: string[];
  onToggleSave?: (id: string) => void;
  onOpenOnboarding?: () => void;
  onNavigate: (tab: string) => void;
  onOpenSearchForLocality?: (locality: string) => void;
  onOpenSearchWithFilters?: (opts: {
    locality?: string;
    category?: PropertyCategory | 'All';
  }) => void;
  onSelectProperty: (prop: Property) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  properties,
  user,
  onboardingPreferences,
  savedPropertyIds = [],
  onToggleSave,
  onOpenOnboarding,
  onNavigate,
  onOpenSearchForLocality,
  onOpenSearchWithFilters,
  onSelectProperty,
  compareIds,
  onToggleCompare
}) => {
  const [heroRolePath, setHeroRolePath] = useState<'seeker' | 'provider' | 'investor'>('seeker');
  const { sampleCount, verifiedCount } = getDatasetCounts(properties);
  const buyListingsCount = properties.filter(p => resolveTransactionType(p) === 'Buy').length;
  // Select 3 featured properties across Student PG, Residential, Commercial
  const featured = [
    properties.find(p => p.category === 'Student PG') || properties[0],
    properties.find(p => p.category === 'Residential') || properties[1],
    properties.find(p => p.category === 'Commercial') || properties[2]
  ].filter(Boolean) as Property[];

  const residentialCount = properties.filter(p => p.category === 'Residential').length;
  const commercialCount = properties.filter(p => p.category === 'Commercial').length;
  const studentPgCount = properties.filter(p => p.category === 'Student PG').length;

  const openCategorySearch = (category: PropertyCategory | 'All') => {
    if (onOpenSearchWithFilters) {
      onOpenSearchWithFilters({ locality: 'All Localities', category });
    } else {
      onNavigate('search');
    }
  };

  return (
    <div className="space-y-12 pb-16">
      {/* Signed-in Role vs Persona Context Bar */}
      {user && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-900">Welcome, {user.fullName}</span>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                  Role: {user.role === 'user' ? 'Property Seeker (Full Catalog)' : user.role}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#144234] border border-emerald-200 text-[11px] font-medium">
                  Persona Preset: {user.persona}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Your {user.persona} persona only personalizes MCDA recommendation defaults — you have full access to Residential, Commercial, PG, Compare, Map, and Historical Rental Insights.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openCategorySearch('Residential')}
                className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Residential ({residentialCount})
              </button>
              <button
                type="button"
                onClick={() => openCategorySearch('Commercial')}
                className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Commercial ({commercialCount})
              </button>
              <button
                type="button"
                onClick={() => openCategorySearch('Student PG')}
                className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Student PG ({studentPgCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="px-3 py-1.5 rounded-lg bg-[#144234]/10 hover:bg-[#144234]/15 text-xs font-semibold text-[#144234] flex items-center gap-1"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Profile</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Hero Section */}
      <section className="relative bg-gradient-to-b from-[#144234]/5 to-transparent pt-8 pb-12 rounded-3xl border border-[#144234]/10 overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            
            {/* Left Content Column */}
            <div className="lg:col-span-7 space-y-5">
              {/* Platform Label */}
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#144234] bg-[#144234]/8 px-3 py-1.5 rounded-md border border-[#144234]/20">
                <GraduationCap className="w-4 h-4 text-[#144234]" />
                <span>CivicRealms BLR · Bengaluru Decision-Support Marketplace</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.15] text-balance">
                One Platform. Every Property Decision.
              </h1>

              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Community-centric Rent &amp; Buy discovery, 360° demonstration tours, buyer EMI &amp; ROI projections, and transparent multi-criteria (MCDA) suitability scoring across {MARKETPLACE_CATEGORIES.length} Bengaluru property categories.
              </p>

              {/* Interactive Role / Intent Path Switcher */}
              <div className="bg-white/90 rounded-2xl border border-slate-200 p-3 space-y-2.5 shadow-2xs max-w-xl">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'seeker' as const, label: 'Property Seeker' },
                    { id: 'provider' as const, label: 'Owner / Builder / Agent' },
                    { id: 'investor' as const, label: 'Investor & Analyst' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHeroRolePath(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        heroRolePath === tab.id
                          ? 'bg-[#144234] text-white'
                          : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {heroRolePath === 'seeker' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                    <span>Compare apartments, PGs, villas &amp; retail by locality, commute &amp; livability.</span>
                    <div className="flex items-center gap-2">
                      {onOpenOnboarding && (
                        <button
                          type="button"
                          onClick={onOpenOnboarding}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 text-[#144234] border border-emerald-200 font-semibold hover:bg-emerald-100 transition-colors flex items-center gap-1"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{onboardingPreferences?.completed ? 'Edit Goals' : '3-Step Onboarding'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate('tours')}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800 font-semibold hover:bg-slate-200 transition-colors flex items-center gap-1"
                      >
                        <Compass className="w-3.5 h-3.5 text-[#144234]" />
                        <span>360° Tours</span>
                      </button>
                    </div>
                  </div>
                )}

                {heroRolePath === 'provider' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                    <span>Publish Rent or Sale listings with gallery photos, plot specs &amp; view tracking.</span>
                    <button
                      type="button"
                      onClick={() => onNavigate(user?.role === 'owner' || user?.role === 'admin' ? 'manage' : 'auth')}
                      className="px-3 py-1.5 rounded-lg bg-[#144234] text-white font-semibold hover:bg-[#1B5441] transition-colors flex items-center gap-1"
                    >
                      <span>{user?.role === 'owner' || user?.role === 'admin' ? 'Open Listing Console' : 'Provider Sign In'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {heroRolePath === 'investor' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                    <span>Model Karnataka stamp duty, loan EMI, gross rental yield &amp; 5-year IRR scenarios.</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('intelligence')}
                      className="px-3 py-1.5 rounded-lg bg-[#0F2744] text-white font-semibold hover:bg-[#173a63] transition-colors flex items-center gap-1"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>Open Intelligence & ROI</span>
                    </button>
                  </div>
                )}
              </div>

              {(onboardingPreferences?.completed || savedPropertyIds.length > 0) && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2 max-w-xl">
                  {onboardingPreferences?.completed && (
                    <span>
                      Tailored for{' '}
                      <strong className="text-[#144234]">
                        {onboardingPreferences.selectedPurposes?.join(', ') || 'Rent'}
                      </strong>{' '}
                      ·{' '}
                      <strong>
                        {onboardingPreferences.selectedCategories?.slice(0, 2).join(', ') ||
                          'All Bengaluru Spaces'}
                      </strong>
                      {onboardingPreferences.preferredLocalities?.length > 0
                        ? ` (${onboardingPreferences.preferredLocalities.slice(0, 2).join(', ')})`
                        : ''}
                    </span>
                  )}
                  {savedPropertyIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onNavigate(user ? 'profile' : 'search')}
                      className="inline-flex items-center gap-1 font-semibold text-[#144234] hover:underline"
                    >
                      <Bookmark className="w-3.5 h-3.5 fill-[#144234]" />
                      <span>{savedPropertyIds.length} Saved</span>
                    </button>
                  )}
                </div>
              )}

              {/* CTAs */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  onClick={() => onNavigate('search')}
                  className="px-5 py-3 text-sm font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-xl shadow-xs transition-colors flex items-center gap-2"
                >
                  <Search className="w-4 h-4" />
                  <span>Search Properties</span>
                </button>

                <button
                  onClick={() => onNavigate('recommend')}
                  className="px-5 py-3 text-sm font-semibold text-[#144234] bg-white border border-[#144234]/30 hover:bg-[#144234]/5 rounded-xl shadow-xs transition-colors flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Recommendation Wizard</span>
                </button>

                <button
                  onClick={() => onNavigate('map')}
                  className="px-4 py-3 text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <MapPin className="w-4 h-4 text-[#144234]" />
                  <span>Interactive Map</span>
                </button>
              </div>

              {/* Trust & Academic Project Metrics */}
              <div className="pt-4 border-t border-slate-200/80 grid grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Property Catalog</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums">
                    {sampleCount} Sample · {verifiedCount} Verified
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Marketplace Scope</span>
                  <span className="text-base font-bold text-[#144234]">
                    Rent &amp; {buyListingsCount} Buy Assets
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Bengaluru Hubs</span>
                  <span className="text-base font-bold text-slate-900">
                    12+ Urban Clusters
                  </span>
                </div>
              </div>
            </div>

            {/* Right Hero Image Card */}
            <div className="lg:col-span-5">
              <div className="relative rounded-2xl overflow-hidden shadow-xl border border-slate-200/80 bg-white">
                <div className="aspect-16/10 bg-slate-100">
                  <img
                    src="/images/bengaluru_skyline_hero_1794064059578.jpg"
                    alt="Modern Bengaluru Skyline with Green Canopy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = '/images/fallback_property.svg';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 bg-white space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-semibold text-[#144234]">Urban Analytics Model</span>
                    <span>Bengaluru Metropolitan Area</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Balancing commercial viability, student accessibility, and resident livability through empirical community metrics.
                  </p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* Explore Complete Catalog by Category & Tool */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Explore All Property Categories & Decision Tools
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unrestricted access to apartments, independent houses, offices, coworking, retail shops, PGs, and 2022 historical market insights
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => openCategorySearch('Residential')}
            className="text-left p-4 bg-white rounded-2xl border border-slate-200 hover:border-[#144234] hover:shadow-xs transition-all group space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-lg bg-[#144234]/10 text-[#144234] flex items-center justify-center">
                <Home className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-mono font-bold text-[#144234]">
                {residentialCount} listings
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900 group-hover:text-[#144234]">
              Residential Search
            </div>
            <p className="text-[11px] text-slate-500">
              1/2/3 BHK apartments, studios & independent houses across Bengaluru.
            </p>
          </button>

          <button
            type="button"
            onClick={() => openCategorySearch('Commercial')}
            className="text-left p-4 bg-white rounded-2xl border border-slate-200 hover:border-[#144234] hover:shadow-xs transition-all group space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center">
                <Briefcase className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-mono font-bold text-teal-800">
                {commercialCount} listings
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900 group-hover:text-[#144234]">
              Commercial Search
            </div>
            <p className="text-[11px] text-slate-500">
              Tech offices, managed coworking suites & retail shop spaces.
            </p>
          </button>

          <button
            type="button"
            onClick={() => openCategorySearch('Student PG')}
            className="text-left p-4 bg-white rounded-2xl border border-slate-200 hover:border-[#144234] hover:shadow-xs transition-all group space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <GraduationCap className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-mono font-bold text-emerald-700">
                {studentPgCount} listings
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900 group-hover:text-[#144234]">
              PG & Student Housing
            </div>
            <p className="text-[11px] text-slate-500">
              Co-living residences, hostels & student rooms near college hubs.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('historical')}
            className="text-left p-4 bg-white rounded-2xl border border-slate-200 hover:border-[#144234] hover:shadow-xs transition-all group space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
                <History className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-mono font-bold text-amber-800">
                879 records
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900 group-hover:text-[#144234]">
              Historical Insights
            </div>
            <p className="text-[11px] text-slate-500">
              2022 Bengaluru rental distributions by locality, BHK & furnishing.
            </p>
          </button>
        </div>
      </section>

      {/* Featured Properties Section */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Featured Property Archetypes</h2>
            <p className="text-sm text-slate-500 mt-1">
              Representative listings across student housing, family apartments, and modern tech offices
            </p>
          </div>
          <button
            onClick={() => onNavigate('search')}
            className="text-xs font-semibold text-[#144234] hover:text-[#1B5441] flex items-center gap-1 self-start sm:self-auto"
          >
            <span>Explore all {properties.length} properties</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {featured.map(prop => (
            <PropertyCard
              key={prop.id}
              property={prop}
              onSelect={onSelectProperty}
              isCompared={compareIds.includes(prop.id)}
              onToggleCompare={onToggleCompare}
              isSaved={savedPropertyIds.includes(prop.id)}
              onToggleSave={onToggleSave}
            />
          ))}
        </div>
      </section>

      {/* How the Recommendation System Works */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#144234] uppercase tracking-wider">
            <Calculator className="w-3.5 h-3.5" />
            <span>MCDM Mathematical Formulation</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            How the Recommendation Engine Calculates Suitability
          </h2>
          <p className="text-sm text-slate-600">
            Unlike opaque machine learning models, our system applies Simple Additive Weighting (SAW) multi-criteria decision analysis. Every score is 100% explainable and verifiable.
          </p>
        </div>

        {/* 5-Factor Criteria Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {[
            {
              weight: '30%',
              factor: 'Budget & Price Headroom',
              desc: 'Evaluates monthly rental against user upper and lower budget ceilings, rewarding budget margin without under-specifying.',
              icon: TrendingUp
            },
            {
              weight: '25%',
              factor: 'Locality & Distance',
              desc: 'Measures radial distance to key Bengaluru commute anchors (universities, tech parks, metros) with locality match bonuses.',
              icon: MapPin
            },
            {
              weight: '20%',
              factor: 'Amenities Alignment',
              desc: 'Computes multi-set overlap of required amenities (high-speed WiFi, backup power, security, food, elevator, etc.).',
              icon: Layers
            },
            {
              weight: '15%',
              factor: 'Transit & Metro Proximity',
              desc: 'Penalizes high commute friction; heavily weights walking proximity (<1 km) to Namma Metro stations and BMTC stops.',
              icon: GitCompare
            },
            {
              weight: '10%',
              factor: 'Community Livability Index',
              desc: 'Aggregates empirical civic indicators: street lighting, walkability, safety, noise level, and neighborhood social facilities.',
              icon: ShieldCheck
            }
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <div 
                key={idx}
                className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col justify-between hover:border-[#144234]/40 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-mono text-xl font-bold text-[#144234] tabular-nums">
                      {item.weight}
                    </span>
                    <Icon className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 mb-1.5 leading-snug">
                    {item.factor}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Academic Equation Card */}
        <div className="bg-slate-900 text-white p-6 rounded-2xl shadow-sm border border-slate-800">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[11px] font-mono text-emerald-400 uppercase tracking-widest block font-semibold">
                Mathematical Model Specification
              </span>
              <div className="text-sm font-mono text-slate-200 bg-slate-950/60 p-3 rounded-lg border border-slate-800 overflow-x-auto">
                Suitability = (0.30 × S_budget) + (0.25 × S_location) + (0.20 × S_amenities) + (0.15 × S_transport) + (0.10 × S_community)
              </div>
            </div>

            <button
              onClick={() => onNavigate('recommend')}
              className="px-5 py-2.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-slate-950 rounded-lg shadow-sm transition-colors shrink-0 flex items-center justify-center gap-1.5"
            >
              <span>Test Algorithm with Your Preferences</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Urban Clusters Covered */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <h3 className="text-xl font-bold text-slate-900">Key Bengaluru Micro-Markets Catalogued</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {[
            { name: 'Koramangala', note: 'Startups & Student Co-Living' },
            { name: 'Indiranagar', note: 'Metro Hub & High-Street' },
            { name: 'HSR Layout', note: 'Tech Incubators & Residencies' },
            { name: 'Whitefield', note: 'ITPL & Purple Line Metro' },
            { name: 'Electronic City', note: 'PESIT & Tech Parks' },
            { name: 'Malleshwaram', note: 'IISc & Academic Enclaves' },
            { name: 'Jayanagar', note: 'Heritage Residential & Greenery' },
            { name: 'Bellandur', note: 'Outer Ring Road Enterprise Corridor' },
            { name: 'Rajajinagar', note: 'WTC & Green Line Metro' },
            { name: 'Hebbal', note: 'Manyata Tech Park & Airport Link' },
            { name: 'BTM Layout', note: 'Silk Board Transit Junction' },
            { name: 'Marathahalli', note: 'Budget Workplaces & Commute' }
          ].map((loc, idx) => (
            <div 
              key={idx}
              onClick={() => {
                if (onOpenSearchForLocality) {
                  onOpenSearchForLocality(loc.name);
                } else {
                  onNavigate('search');
                }
              }}
              className="p-3 bg-white rounded-xl border border-slate-200/80 hover:border-[#144234] hover:shadow-xs transition-all cursor-pointer group"
            >
              <div className="text-xs font-bold text-slate-900 group-hover:text-[#144234] transition-colors">
                {loc.name}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                {loc.note}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
