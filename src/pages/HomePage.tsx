import React from 'react';
import { Property } from '../types/property';
import { PropertyCard } from '../components/common/PropertyCard';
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
  GraduationCap
} from 'lucide-react';

interface HomePageProps {
  properties: Property[];
  onNavigate: (tab: string) => void;
  onSelectProperty: (prop: Property) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  properties,
  onNavigate,
  onSelectProperty,
  compareIds,
  onToggleCompare
}) => {
  // Select 3 featured properties across Student PG, Residential, Commercial
  const featured = [
    properties.find(p => p.category === 'Student PG') || properties[0],
    properties.find(p => p.category === 'Residential') || properties[1],
    properties.find(p => p.category === 'Commercial') || properties[2]
  ].filter(Boolean) as Property[];

  return (
    <div className="space-y-16 pb-16">
      {/* Hero Section */}
      <section className="relative bg-gradient-to-b from-[#144234]/5 to-transparent pt-8 pb-12 rounded-3xl border border-[#144234]/10 overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            
            {/* Left Content Column */}
            <div className="lg:col-span-7 space-y-6">
              {/* Academic Cap / Project Label */}
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#144234] bg-[#144234]/8 px-3 py-1.5 rounded-md border border-[#144234]/20">
                <GraduationCap className="w-4 h-4 text-[#144234]" />
                <span>College Engineering Capstone · Urban DSS Project</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.15] text-balance">
                Community-Centric Real Estate Recommendation & Decision Support System
              </h1>

              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                An explainable, multi-criteria decision analysis (MCDA) framework evaluating housing, student co-living, and commercial office spaces across Bengaluru urban corridors based on transparent mathematical scoring.
              </p>

              {/* CTAs */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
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
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Sample Dataset</span>
                  <span className="text-base font-bold font-mono text-slate-900 tabular-nums">
                    {properties.length} Verified Entries
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Scoring Engine</span>
                  <span className="text-base font-bold text-[#144234]">
                    Rule-Based MCDA
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block uppercase font-medium">Bengaluru Hubs</span>
                  <span className="text-base font-bold text-slate-900">
                    10+ Urban Clusters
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
              onClick={() => onNavigate('search')}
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
