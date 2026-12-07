import React, { useState } from 'react';
import { 
  Building2, 
  Search, 
  Sparkles, 
  GitCompare, 
  MapPin, 
  BarChart3, 
  History,
  SlidersHorizontal,
  Compass,
  Calculator,
  Menu,
  X,
  LogIn,
  Lock,
  User as UserIcon,
  LogOut
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  compareCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab, compareCount }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, isAuthenticated, logout } = useAuth();

  const canManage = user?.role === 'owner' || user?.role === 'admin';

  const navItems = [
    { id: 'home', label: 'Home', icon: Building2 },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'recommend', label: 'Recommendations', icon: Sparkles },
    { id: 'compare', label: 'Compare', icon: GitCompare, badge: compareCount > 0 ? compareCount : null },
    { id: 'map', label: 'Map View', icon: MapPin },
    { id: 'tours', label: '360° Tours', icon: Compass },
    { id: 'intelligence', label: 'Intelligence', icon: Calculator },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'historical', label: 'Historical Insights', icon: History },
    { id: 'manage', label: 'Manage Data', icon: SlidersHorizontal, protectedLock: !canManage }
  ];

  const handleNavClick = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-16">
          {/* Zone 1: Wordmark */}
          <button 
            onClick={() => handleNavClick('home')}
            className="flex items-center gap-2 text-left text-slate-900 group shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-[#144234] flex items-center justify-center text-white font-bold text-sm tracking-tight shadow-sm">
              CR
            </div>
            <div>
              <span className="text-sm xl:text-base font-bold tracking-tight text-slate-900 block leading-tight whitespace-nowrap">
                CivicRealms BLR
              </span>
              <span className="text-[10px] text-slate-500 font-normal hidden xl:block whitespace-nowrap">
                One Platform · Decision Support
              </span>
            </div>
          </button>

          {/* Zone 2: Navigation Links (single-line, clean typography) */}
          <nav className="hidden lg:flex items-center gap-2 xl:gap-3 text-xs font-medium text-slate-600">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`flex items-center gap-1 py-1.5 transition-colors whitespace-nowrap shrink-0 text-[11px] xl:text-xs ${
                    isActive
                      ? 'text-[#144234] font-semibold border-b-2 border-[#144234]'
                      : 'hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 opacity-70" />
                  <span>{item.label}</span>
                  {item.protectedLock && (
                    <Lock className="w-3 h-3 text-slate-400" aria-label="Role protected" />
                  )}
                  {item.badge && (
                    <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-mono font-bold bg-[#144234]/10 text-[#144234] rounded">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action + Auth Account Control */}
          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => handleNavClick('recommend')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Run MCDA</span>
            </button>

            {isAuthenticated && user ? (
              <button
                onClick={() => handleNavClick('profile')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                  activeTab === 'profile'
                    ? 'bg-[#144234]/10 border-[#144234] text-[#144234]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
                title={`Signed in as ${user.fullName} (${user.role} · ${user.persona})`}
              >
                <span className="w-5 h-5 rounded-md bg-[#144234] text-white text-[10px] font-bold flex items-center justify-center">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[90px] truncate">{user.fullName.split(' ')[0]}</span>
                <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  {user.role}
                </span>
              </button>
            ) : (
              <button
                onClick={() => handleNavClick('auth')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  activeTab === 'auth'
                    ? 'bg-[#144234]/10 border-[#144234] text-[#144234]'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="flex lg:hidden items-center gap-2">
            {isAuthenticated && user ? (
              <button
                onClick={() => handleNavClick('profile')}
                className="sm:hidden px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 flex items-center gap-1.5"
              >
                <span className="w-4 h-4 rounded bg-[#144234] text-white text-[9px] font-bold flex items-center justify-center">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[70px] truncate">{user.fullName.split(' ')[0]}</span>
              </button>
            ) : (
              <button
                onClick={() => handleNavClick('auth')}
                className="sm:hidden px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 flex items-center gap-1"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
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

      {/* Tablet / Split-Preview Horizontal Quick Nav (< 1024px) so all sections remain 1-click accessible */}
      <nav
        aria-label="Primary sections"
        className="lg:hidden border-t border-slate-100 bg-slate-50/80 px-4 sm:px-6 overflow-x-auto"
      >
        <div className="flex items-center gap-1.5 py-1.5 min-w-max">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#144234] text-white font-semibold shadow-2xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
                {item.protectedLock && (
                  <Lock
                    className={`w-3 h-3 ${isActive ? 'text-emerald-200' : 'text-slate-400'}`}
                    aria-label="Role protected"
                  />
                )}
                {item.badge && (
                  <span
                    className={`px-1 py-0.2 text-[10px] font-mono font-bold rounded ${
                      isActive ? 'bg-white/20 text-white' : 'bg-[#144234]/10 text-[#144234]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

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
                  {item.protectedLock && <Lock className="w-3 h-3 text-slate-400" />}
                </div>
                {item.badge && (
                  <span className="px-1.5 py-0.5 text-xs font-mono font-bold bg-[#144234] text-white rounded">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <button
              onClick={() => handleNavClick('recommend')}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#144234] rounded-lg flex items-center justify-center gap-2 shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              <span>Run MCDA Recommender</span>
            </button>

            {isAuthenticated && user ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleNavClick('profile')}
                  className="py-2.5 px-3 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-center gap-1.5"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Profile ({user.role})</span>
                </button>
                <button
                  onClick={async () => {
                    await logout();
                    handleNavClick('home');
                  }}
                  className="py-2.5 px-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => handleNavClick('auth')}
                className="w-full py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg flex items-center justify-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In / Register</span>
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
