/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  User,
  ShieldCheck,
  KeyRound,
  Save,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Users,
  Building2,
  Sparkles,
  Search,
  MapPin,
  ArrowRight,
  MessageSquare,
  Send,
  Star,
  Home,
  Briefcase,
  GraduationCap,
  GitCompare,
  History,
  BarChart3,
  Bookmark,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getAvailableLocalityOptions } from '../utils/amenities';
import type {
  ProviderAccountType,
  UserPersona,
  UserProfile,
  UserRole,
} from '../types/auth';
import type {
  Property,
  PropertyCategory,
  RecommendationPreferences,
  RecommendationResult,
} from '../types/property';
import { rankProperties } from '../utils/recommendationEngine';
import { derivePreferencesFromPersona } from '../utils/profilePreferences';
import { PropertyCard } from '../components/common/PropertyCard';
import {
  fetchMyEnquiriesFromApi,
  fetchUserFeedbackViaApi,
  submitUserFeedbackViaApi,
  type PropertyEnquiryItem,
  type UserFeedbackItem,
} from '../utils/storage';

interface ProfilePageProps {
  onNavigate: (tab: string) => void;
  properties: Property[];
  preferences: RecommendationPreferences;
  onSelectProperty: (prop: Property, recResult?: RecommendationResult) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  onOpenSearchForLocality?: (locality: string) => void;
  onOpenSearchWithFilters?: (opts: {
    locality?: string;
    category?: PropertyCategory | 'All';
  }) => void;
  onPreferencesSynced?: (prefs: RecommendationPreferences) => void;
  onOpenOnboarding?: () => void;
}

const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  user: 'bg-slate-100 text-slate-700 border-slate-200',
  owner: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  admin: 'bg-amber-50 text-amber-800 border-amber-200',
};

const ROLE_DISPLAY: Record<UserRole, string> = {
  user: 'Property Seeker (User)',
  owner: 'Property Owner / Agent',
  admin: 'Platform Admin',
};

export const ProfilePage: React.FC<ProfilePageProps> = ({
  onNavigate,
  properties,
  preferences,
  onSelectProperty,
  compareIds,
  onToggleCompare,
  onOpenSearchForLocality,
  onOpenSearchWithFilters,
  onPreferencesSynced,
  onOpenOnboarding,
}) => {
  const {
    user,
    logout,
    updateProfile,
    changePassword,
    authFetch,
    onboardingPreferences,
    savedPropertyIds,
    toggleSavedProperty,
  } = useAuth();

  // Profile form state
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [persona, setPersona] = useState<UserPersona>(user?.persona || 'Student');
  const [providerAccountType, setProviderAccountType] = useState<ProviderAccountType>(
    user?.providerAccountType || 'Individual Owner'
  );
  const [preferredLocality, setPreferredLocality] = useState(
    user?.preferredLocality || 'All Localities'
  );
  const [organizationOrCollege, setOrganizationOrCollege] = useState(
    user?.organizationOrCollege || ''
  );
  const [bio, setBio] = useState(user?.bio || '');
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  // Admin user directory state
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  // User feedback state (persisted in Supabase user_feedback table)
  const [feedbackCategory, setFeedbackCategory] =
    useState<UserFeedbackItem['category']>('recommendation_accuracy');
  const [feedbackRating, setFeedbackRating] = useState<number>(5);
  const [feedbackPropertyId, setFeedbackPropertyId] = useState<string>('');
  const [feedbackMessage, setFeedbackMessage] = useState<string>('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [myFeedback, setMyFeedback] = useState<UserFeedbackItem[]>([]);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [myEnquiries, setMyEnquiries] = useState<PropertyEnquiryItem[]>([]);
  const [loadingEnquiries, setLoadingEnquiries] = useState(false);
  const [previewCategoryTab, setPreviewCategoryTab] = useState<
    'persona' | 'All' | 'Residential' | 'Commercial' | 'Student PG'
  >('persona');

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone || '');
      setPersona(user.persona);
      setProviderAccountType(user.providerAccountType || 'Individual Owner');
      setPreferredLocality(user.preferredLocality);
      setOrganizationOrCollege(user.organizationOrCollege || '');
      setBio(user.bio || '');
    }
  }, [user]);

  const fetchMyFeedback = useCallback(async () => {
    if (!user) return;
    setLoadingFeedback(true);
    try {
      const list = await fetchUserFeedbackViaApi(authFetch);
      setMyFeedback(list);
    } catch {
      // Silently preserve existing state if offline
    } finally {
      setLoadingFeedback(false);
    }
  }, [user, authFetch]);

  const fetchMyEnquiries = useCallback(async () => {
    if (!user) return;
    setLoadingEnquiries(true);
    try {
      const list = await fetchMyEnquiriesFromApi(authFetch);
      setMyEnquiries(list);
    } catch {
      // Silently preserve existing state if offline
    } finally {
      setLoadingEnquiries(false);
    }
  }, [user, authFetch]);

  const fetchAdminUsers = useCallback(async () => {
    if (user?.role !== 'admin') return;
    setLoadingUsers(true);
    try {
      const res = await authFetch('/api/admin/users');
      if (res.ok) {
        const data = await res.json();
        setAllUsers(data.users || []);
      }
    } finally {
      setLoadingUsers(false);
    }
  }, [user?.role, authFetch]);

  useEffect(() => {
    fetchAdminUsers();
    fetchMyFeedback();
    fetchMyEnquiries();
  }, [fetchAdminUsers, fetchMyFeedback, fetchMyEnquiries]);

  const liveProfilePreferences = useMemo<RecommendationPreferences>(() => {
    const activePersona = user?.persona || persona;
    const activeLocality = user?.preferredLocality || preferredLocality || 'All Localities';
    return derivePreferencesFromPersona(activePersona, activeLocality, preferences);
  }, [preferences, user?.persona, user?.preferredLocality, persona, preferredLocality]);

  const topProfileMatches = useMemo(() => {
    if (previewCategoryTab === 'persona') {
      const ranked = rankProperties(properties, liveProfilePreferences);
      if (ranked.length > 0) {
        return ranked.slice(0, 3);
      }
      return rankProperties(properties, {
        ...liveProfilePreferences,
        preferredCategory: 'All',
      }).slice(0, 3);
    }

    const previewPrefs: RecommendationPreferences = {
      ...liveProfilePreferences,
      preferredCategory: previewCategoryTab,
      minBudget: 0,
      maxBudget: 250000,
      targetLocality: 'All Localities',
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
      minCommunityScore: 0,
      requiresMetro: false,
      requiredAmenities: [],
    };
    return rankProperties(properties, previewPrefs).slice(0, 3);
  }, [properties, liveProfilePreferences, previewCategoryTab]);

  const savedPropertiesList = useMemo(
    () => properties.filter((p) => savedPropertyIds.includes(p.id)),
    [properties, savedPropertyIds]
  );

  if (!user) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    const res = await updateProfile({
      fullName,
      phone,
      persona,
      ...(user.role === 'owner' ? { providerAccountType } : {}),
      preferredLocality,
      organizationOrCollege,
      bio,
    });
    setSavingProfile(false);

    if (res.error) {
      setProfileMsg({ type: 'err', text: res.error });
    } else {
      const nextPersona = res.user?.persona || persona;
      const nextLocality = res.user?.preferredLocality || preferredLocality;
      const syncedPrefs = derivePreferencesFromPersona(
        nextPersona,
        nextLocality,
        preferences
      );
      onPreferencesSynced?.(syncedPrefs);
      setProfileMsg({
        type: 'ok',
        text: `Profile saved! MCDA recommendations and search filters are now tuned for ${nextPersona} in ${nextLocality}.`,
      });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);

    if (newPassword !== confirmNewPassword) {
      setPwdMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }

    setSavingPwd(true);
    const res = await changePassword({ currentPassword, newPassword });
    setSavingPwd(false);

    if (res.error) {
      setPwdMsg({ type: 'err', text: res.error });
    } else {
      setPwdMsg({ type: 'ok', text: 'Password updated securely.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  };

  const handleAdminRoleChange = async (
    targetId: string,
    nextRole: UserRole,
    nextVerified: boolean
  ) => {
    setAdminMsg(null);
    const res = await authFetch(`/api/admin/users/${targetId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role: nextRole, isVerified: nextVerified }),
    });
    if (res.ok) {
      const data = await res.json();
      setAllUsers((prev) => prev.map((u) => (u.id === targetId ? data.user : u)));
      setAdminMsg(`Updated permissions for ${data.user.fullName}.`);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackNotice(null);
    if (feedbackMessage.trim().length < 5) {
      setFeedbackNotice({
        type: 'err',
        text: 'Please write at least 5 characters describing your feedback.',
      });
      return;
    }

    setSubmittingFeedback(true);
    try {
      const created = await submitUserFeedbackViaApi(authFetch, {
        category: feedbackCategory,
        rating: feedbackRating,
        propertyId: feedbackPropertyId || null,
        message: feedbackMessage.trim(),
      });
      setMyFeedback((prev) => [created, ...prev]);
      setFeedbackMessage('');
      setFeedbackPropertyId('');
      setFeedbackNotice({
        type: 'ok',
        text: 'Thank you! Your feedback has been securely saved to the database for admin review.',
      });
    } catch (err: any) {
      setFeedbackNotice({
        type: 'err',
        text: err?.message || 'Unable to submit feedback right now.',
      });
    } finally {
      setSubmittingFeedback(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 pb-20">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#144234] text-white flex items-center justify-center text-lg font-bold shrink-0">
            {user.fullName
              .split(' ')
              .map((s) => s[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{user.fullName}</h1>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${
                  ROLE_BADGE_STYLES[user.role]
                }`}
              >
                {ROLE_DISPLAY[user.role]}
              </span>
              {user.isVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                  <ShieldCheck className="w-3 h-3" />
                  Verified
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 font-mono">{user.email}</div>
            <div className="text-[11px] text-slate-500">
              Persona preference: <strong className="text-slate-700">{user.persona}</strong>{' '}
              (sets default MCDA preferences only — full Residential, Commercial, PG, Search, Compare & Historical access enabled)
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(user.role === 'owner' || user.role === 'admin') && (
            <button
              type="button"
              onClick={() => onNavigate('manage')}
              className="px-4 py-2 text-xs font-semibold bg-[#144234] hover:bg-[#1B5441] text-white rounded-xl transition-colors flex items-center gap-1.5"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Manage Listings</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await logout();
              onNavigate('home');
            }}
            className="px-4 py-2 text-xs font-semibold bg-white border border-slate-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 rounded-xl transition-colors flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Complete Application Quick Explorer (Unrestricted for all roles & personas) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Explore Complete Property Search & Decision Support Application
            </h2>
            <p className="text-xs text-slate-500">
              Your <span className="font-semibold text-slate-700">{user.persona}</span> persona never limits property categories — jump directly into any module below.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              if (onOpenSearchWithFilters) {
                onOpenSearchWithFilters({ locality: 'All Localities', category: 'All' });
              } else {
                onNavigate('search');
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-[#144234] text-white font-semibold hover:bg-[#1B5441] transition-colors inline-flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            <span>All Property Search ({properties.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (onOpenSearchWithFilters) {
                onOpenSearchWithFilters({ locality: 'All Localities', category: 'Residential' });
              } else {
                onNavigate('search');
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 font-semibold hover:bg-slate-100 transition-colors inline-flex items-center gap-1.5"
          >
            <Home className="w-3.5 h-3.5 text-[#144234]" />
            <span>Residential (Apartments & Houses)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (onOpenSearchWithFilters) {
                onOpenSearchWithFilters({ locality: 'All Localities', category: 'Commercial' });
              } else {
                onNavigate('search');
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 font-semibold hover:bg-slate-100 transition-colors inline-flex items-center gap-1.5"
          >
            <Briefcase className="w-3.5 h-3.5 text-teal-700" />
            <span>Commercial (Offices, Shops & Coworking)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (onOpenSearchWithFilters) {
                onOpenSearchWithFilters({ locality: 'All Localities', category: 'Student PG' });
              } else {
                onNavigate('search');
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 font-semibold hover:bg-slate-100 transition-colors inline-flex items-center gap-1.5"
          >
            <GraduationCap className="w-3.5 h-3.5 text-emerald-700" />
            <span>Student PG & Co-Living</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('recommend')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#144234]" />
            <span>MCDA Recommendations</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
          >
            <GitCompare className="w-3.5 h-3.5 text-[#144234]" />
            <span>Compare ({compareIds.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
          >
            <MapPin className="w-3.5 h-3.5 text-[#144234]" />
            <span>Map View</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#144234]" />
            <span>Analytics</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('historical')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5 text-amber-700" />
            <span>Historical Insights</span>
          </button>
        </div>
      </div>

      {/* Personalized Bengaluru Matches & Category Preview */}
      <div
        id="profile-recommendations-panel"
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#144234]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Profile Synced to MCDA Engine</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {previewCategoryTab === 'persona'
                ? `Top Matches for ${user.persona} · ${user.preferredLocality}`
                : previewCategoryTab === 'All'
                  ? 'Top Matches Across All Categories'
                  : `Top ${previewCategoryTab} Matches`}
            </h2>
            <p className="text-xs text-slate-500">
              {previewCategoryTab === 'persona'
                ? `Default persona preset (${liveProfilePreferences.preferredCategory}, ₹${liveProfilePreferences.minBudget.toLocaleString('en-IN')}–₹${liveProfilePreferences.maxBudget.toLocaleString('en-IN')}/mo). Switch tabs below to preview Residential, Commercial, or All listings.`
                : `Previewing ${previewCategoryTab === 'All' ? 'all public property categories' : previewCategoryTab} across Bengaluru.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('recommend')}
              className="px-4 py-2 text-xs font-semibold bg-[#144234] hover:bg-[#1B5441] text-white rounded-xl transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Open Full MCDA Wizard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenSearchForLocality) {
                  onOpenSearchForLocality(user.preferredLocality);
                } else {
                  onNavigate('search');
                }
              }}
              className="px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl transition-colors flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              <span>
                {user.preferredLocality && user.preferredLocality !== 'All Localities'
                  ? `Browse ${user.preferredLocality}`
                  : 'Browse Directory'}
              </span>
            </button>
          </div>
        </div>

        {/* Category Preview Switcher */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'persona', label: `Persona Preset (${liveProfilePreferences.preferredCategory})` },
              { id: 'All', label: 'All Categories' },
              { id: 'Residential', label: 'Residential' },
              { id: 'Commercial', label: 'Commercial' },
              { id: 'Student PG', label: 'Student PG' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPreviewCategoryTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                previewCategoryTab === tab.id
                  ? 'bg-[#144234] text-white border-[#144234]'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {topProfileMatches.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {topProfileMatches.map((match) => (
              <PropertyCard
                key={match.property.id}
                property={match.property}
                onSelect={(prop) => onSelectProperty(prop, match)}
                isCompared={compareIds.includes(match.property.id)}
                onToggleCompare={onToggleCompare}
                isSaved={savedPropertyIds.includes(match.property.id)}
                onToggleSave={(id) => void toggleSavedProperty(id)}
                suitabilityScore={match.suitabilityScore}
                rank={match.rank}
                scoreBreakdownSnippet={match.keyHighlights.join(' · ')}
              />
            ))}
          </div>
        ) : (
          <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
            No published listings matched right now. Use <span className="font-semibold">All Property Search</span> or{' '}
            <span className="font-semibold">Open Full MCDA Wizard</span> to adjust filters.
          </div>
        )}
      </div>

      {/* Saved Properties & Onboarding Preferences */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#144234]">
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved Properties Watchlist ({savedPropertiesList.length})</span>
            </div>
            <p className="text-xs text-slate-500">
              {onboardingPreferences?.completed
                ? `Onboarding goal: ${onboardingPreferences.selectedPurposes?.join(', ') || 'Rent'} · ${onboardingPreferences.selectedCategories?.slice(0, 2).join(', ') || 'All Categories'} · Budget up to ₹${Number(onboardingPreferences.maxBudget || 0).toLocaleString('en-IN')}`
                : 'Save listings while browsing or run the 3-step onboarding wizard to personalize MCDA defaults.'}
            </p>
          </div>
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#144234]/10 text-[#144234] hover:bg-[#144234]/15 transition-colors inline-flex items-center gap-1.5 shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Customize Onboarding</span>
            </button>
          )}
        </div>

        {savedPropertiesList.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {savedPropertiesList.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                onSelect={(item) => onSelectProperty(item)}
                isCompared={compareIds.includes(prop.id)}
                onToggleCompare={onToggleCompare}
                isSaved={true}
                onToggleSave={(id) => void toggleSavedProperty(id)}
              />
            ))}
          </div>
        ) : (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            No properties bookmarked yet. Click the Bookmark icon on any property card or detail modal to save it here.
          </div>
        )}
      </div>

      {/* Main Profile & Security Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Profile Details Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <User className="w-4 h-4 text-[#144234]" />
            <h2 className="text-sm font-bold text-slate-900">Profile & Bengaluru Preferences</h2>
          </div>

          {profileMsg && (
            <div
              className={`p-3.5 rounded-xl border space-y-2.5 ${
                profileMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-start gap-2">
                {profileMsg.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="font-medium">{profileMsg.text}</span>
              </div>

              {profileMsg.type === 'ok' && (
                <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                  <button
                    type="button"
                    onClick={() => onNavigate('recommend')}
                    className="px-3 py-1.5 rounded-lg bg-[#144234] hover:bg-[#1B5441] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>View in MCDA Wizard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenSearchForLocality) {
                        onOpenSearchForLocality(user.preferredLocality);
                      } else {
                        onNavigate('search');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                  >
                    <Search className="w-3 h-3" />
                    <span>
                      {user.preferredLocality !== 'All Localities'
                        ? `Search in ${user.preferredLocality}`
                        : 'Property Search'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('map')}
                    className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>Open Map View</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Full Name *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Phone Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Decision Persona</label>
              <select
                value={persona}
                onChange={(e) => setPersona(e.target.value as UserPersona)}
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value="Student">Student</option>
                <option value="Working Professional">Working Professional</option>
                <option value="Family">Family</option>
                <option value="Startup / Business">Startup / Business</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Preferred Locality</label>
              <select
                value={preferredLocality}
                onChange={(e) => setPreferredLocality(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                {getAvailableLocalityOptions(properties).map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {user.role === 'owner' && (
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">
                Provider Account Classification
              </label>
              <select
                value={providerAccountType}
                onChange={(e) => setProviderAccountType(e.target.value as ProviderAccountType)}
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value="Individual Owner">Individual Owner</option>
                <option value="Landlord">Landlord</option>
                <option value="Real-Estate Agent / Broker">Real-Estate Agent / Broker</option>
                <option value="Builder / Developer">Builder / Developer</option>
                <option value="PG & Co-Living Operator">PG &amp; Co-Living Operator</option>
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              Organization / College / Agency
            </label>
            <input
              type="text"
              value={organizationOrCollege}
              onChange={(e) => setOrganizationOrCollege(e.target.value)}
              placeholder="e.g. IISc Bengaluru / Koramangala Realty"
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">Bio / Housing Notes</label>
            <textarea
              rows={3}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Brief notes on commute requirements, PG/flat preferences, or agency focus..."
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>

        {/* Security / Change Password Card */}
        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <KeyRound className="w-4 h-4 text-[#144234]" />
            <h2 className="text-sm font-bold text-slate-900">Password & Security</h2>
          </div>

          {pwdMsg && (
            <div
              className={`p-3 rounded-xl border flex items-center gap-2 ${
                pwdMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {pwdMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{pwdMsg.text}</span>
            </div>
          )}

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">Current Password *</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              New Password * <span className="text-slate-400 font-normal">(min 8 chars)</span>
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">Confirm New Password *</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={savingPwd}
            className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors"
          >
            {savingPwd ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
      </div>

      {/* Private User Feedback & Admin Review Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmitFeedback}
          className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <MessageSquare className="w-4 h-4 text-[#144234]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Submit Feedback</h2>
              <p className="text-[11px] text-slate-500">
                Share recommendation accuracy notes, property data updates, or feature requests privately.
              </p>
            </div>
          </div>

          {feedbackNotice && (
            <div
              className={`p-3 rounded-xl border flex items-center gap-2 ${
                feedbackNotice.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedbackNotice.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedbackNotice.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Category</label>
              <select
                value={feedbackCategory}
                onChange={(e) =>
                  setFeedbackCategory(e.target.value as UserFeedbackItem['category'])
                }
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value="recommendation_accuracy">MCDA Recommendation Accuracy</option>
                <option value="property_data">Property Data / Pricing Accuracy</option>
                <option value="community_safety">Community & Locality Safety</option>
                <option value="feature_request">Feature Request</option>
                <option value="bug_report">Bug Report</option>
                <option value="general">General Feedback</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Experience Rating</label>
              <select
                value={feedbackRating}
                onChange={(e) => setFeedbackRating(Number(e.target.value))}
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value={5}>5 / 5 — Excellent</option>
                <option value={4}>4 / 5 — Helpful</option>
                <option value={3}>3 / 5 — Satisfactory</option>
                <option value={2}>2 / 5 — Needs Improvement</option>
                <option value={1}>1 / 5 — Poor</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              Related Property <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <select
              value={feedbackPropertyId}
              onChange={(e) => setFeedbackPropertyId(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
            >
              <option value="">Platform-wide / General Experience</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.locality})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">Your Feedback *</label>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={2000}
              value={feedbackMessage}
              onChange={(e) => setFeedbackMessage(e.target.value)}
              placeholder="Tell us how well the Bengaluru localities, rents, or MCDA weights matched your search..."
              className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingFeedback}
              className="px-5 py-2.5 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingFeedback ? 'Submitting...' : 'Submit Feedback'}</span>
            </button>
          </div>
        </form>

        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                My Submitted Feedback ({myFeedback.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Private to your account & platform moderators.
              </p>
            </div>
          </div>

          {loadingFeedback ? (
            <div className="py-6 text-center text-slate-500">Loading feedback history...</div>
          ) : myFeedback.length === 0 ? (
            <div className="py-8 px-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-slate-500">
              You have not submitted any feedback yet. Use the form on the left to share input on Bengaluru listings or MCDA results.
            </div>
          ) : (
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {myFeedback.map((fb) => (
                <div
                  key={fb.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800 capitalize">
                        {fb.category.replace(/_/g, ' ')}
                      </span>
                      {fb.rating !== null && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-semibold">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                          {fb.rating}/5
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        fb.status === 'resolved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : fb.status === 'in_review'
                            ? 'bg-amber-100 text-amber-900'
                            : fb.status === 'archived'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {fb.status.replace('_', ' ')}
                    </span>
                  </div>

                  {fb.propertyName && (
                    <div className="text-[11px] font-medium text-[#144234]">
                      Property: {fb.propertyName}
                    </div>
                  )}

                  <p className="text-slate-700 leading-relaxed">{fb.message}</p>

                  {fb.adminNotes && (
                    <div className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700">
                      <span className="font-semibold text-[#144234]">Admin Note: </span>
                      {fb.adminNotes}
                    </div>
                  )}

                  <div className="text-[10px] text-slate-400 font-mono">
                    Submitted {new Date(fb.submittedAt).toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* My Submitted Property Enquiries (All Categories) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              My Property Enquiries ({myEnquiries.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Track visit requests and enquiries you submitted across Residential, Commercial, and Student PG listings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className="text-xs font-semibold text-[#144234] hover:underline"
          >
            Browse Properties
          </button>
        </div>

        {loadingEnquiries ? (
          <div className="py-6 text-center text-slate-500">Loading your enquiries...</div>
        ) : myEnquiries.length === 0 ? (
          <div className="py-6 px-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-slate-500">
            You have not sent any property enquiries yet. Open any Residential, Commercial, or Student PG property card to send an enquiry.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myEnquiries.map((enq) => (
              <div
                key={enq.id}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {enq.propertyName || enq.propertyId}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      enq.status === 'responded'
                        ? 'bg-emerald-100 text-emerald-800'
                        : enq.status === 'closed'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {enq.status}
                  </span>
                </div>
                <div className="text-[11px] text-[#144234] font-medium">
                  {enq.propertyCategory ? `${enq.propertyCategory} · ` : ''}
                  {enq.propertyLocality || enq.propertyId}
                </div>
                <p className="text-slate-600 leading-relaxed">{enq.message}</p>
                <div className="text-[10px] text-slate-400 font-mono">
                  Sent {new Date(enq.createdAt).toLocaleString('en-IN')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Admin-Only User & Role Access Control Table */}
      {user.role === 'admin' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#144234]" />
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Admin Access Control · Registered Users ({allUsers.length})
              </span>
            </div>
            {adminMsg && (
              <span className="text-xs text-emerald-700 font-medium">{adminMsg}</span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Persona / Locality</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingUsers ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      Loading registered accounts...
                    </td>
                  </tr>
                ) : (
                  allUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{u.fullName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {u.persona} · {u.preferredLocality}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.role}
                          disabled={u.id === user.id}
                          onChange={(e) =>
                            handleAdminRoleChange(
                              u.id,
                              e.target.value as UserRole,
                              u.isVerified
                            )
                          }
                          className="p-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold disabled:opacity-60"
                        >
                          <option value="user">User</option>
                          <option value="owner">Owner / Agent</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminRoleChange(u.id, u.role, !u.isVerified)
                          }
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors ${
                            u.isVerified
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {u.isVerified ? 'Verified' : 'Mark Verified'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
