import React, { useState } from 'react';
import { 
  Building2, 
  Search, 
  Sparkles, 
  GitCompare, 
  MapPin, 
  BarChart3, 
  SlidersHorizontal,
  Menu,
  X
} from 'lucide-react';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  compareCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab, compareCount }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = [
    { id: 'home', label: 'Home', icon: Building2 },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'recommend', label: 'Recommendations', icon: Sparkles },
    { id: 'compare', label: 'Compare', icon: GitCompare, badge: compareCount > 0 ? compareCount : null },
    { id: 'map', label: 'Map View', icon: MapPin },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'manage', label: 'Manage Data', icon: SlidersHorizontal }
  ];

  const handleNavClick = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-8 h-16">
          {/* Zone 1: Wordmark */}
          <button 
            onClick={() => handleNavClick('home')}
            className="flex items-center gap-2.5 text-left text-slate-900 group"
          >
            <div className="w-8 h-8 rounded-lg bg-[#144234] flex items-center justify-center text-white font-bold text-sm tracking-tight shadow-sm">
              CR
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900 block leading-tight">
                CivicRealms BLR
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                Decision Support System
              </span>
            </div>
          </button>

          {/* Zone 2: Navigation Links (single-line, clean typography) */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 text-sm ${
                    isActive
                      ? 'text-[#144234] font-semibold border-b-2 border-[#144234]'
                      : 'hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 opacity-70" />
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="ml-1 px-1.5 py-0.2 text-[10px] font-mono font-bold bg-[#144234]/10 text-[#144234] rounded">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <button
              onClick={() => handleNavClick('recommend')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Run MCDA Recommender</span>
            </button>
          </div>

          {/* Mobile menu button */}
          <div className="flex lg:hidden items-center">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-slate-600 hover:text-slate-900 focus:outline-none"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-b border-slate-200 bg-white px-4 pt-2 pb-4 space-y-1">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                  isActive
                    ? 'bg-[#144234]/10 text-[#144234] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="px-1.5 py-0.5 text-xs font-mono font-bold bg-[#144234] text-white rounded">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          <div className="pt-2">
            <button
              onClick={() => handleNavClick('recommend')}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#144234] rounded-lg flex items-center justify-center gap-2 shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              <span>Run MCDA Recommender</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
