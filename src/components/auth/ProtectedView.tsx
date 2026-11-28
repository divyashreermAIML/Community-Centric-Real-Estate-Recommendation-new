/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ShieldAlert, Lock, UserCheck, ArrowLeft, LogIn } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { UserRole } from '../../types/auth';

interface ProtectedViewProps {
  allowedRoles: UserRole[];
  sectionName: string;
  sectionDescription: string;
  onNavigate: (tab: string) => void;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<UserRole, string> = {
  user: 'Property Seeker (User)',
  owner: 'Property Owner / Agent',
  admin: 'Platform Admin',
};

export const ProtectedView: React.FC<ProtectedViewProps> = ({
  allowedRoles,
  sectionName,
  sectionDescription,
  onNavigate,
  children,
}) => {
  const { user, isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
          <div className="w-8 h-8 border-2 border-[#144234] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600 font-medium">Verifying account session...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 pb-20">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="bg-[#144234] px-6 py-5 text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">Sign In Required</h2>
              <p className="text-xs text-emerald-100/80">
                Protected workspace: {sectionName}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <p className="text-sm text-slate-600 leading-relaxed">
              {sectionDescription}
            </p>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                Authorized Roles for This Section
              </div>
              <div className="flex flex-wrap gap-2">
                {allowedRoles.map((role) => (
                  <span
                    key={role}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#144234]" />
                    {ROLE_LABELS[role]}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('auth')}
                className="px-5 py-2.5 bg-[#144234] hover:bg-[#1B5441] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In or Create Account</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('search')}
                className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Property Search</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 pb-20">
        <div className="bg-white rounded-2xl border border-amber-200 shadow-xs overflow-hidden">
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                Role Permission Required
              </h2>
              <p className="text-xs text-amber-800">
                You are currently signed in as <span className="font-semibold">{ROLE_LABELS[user.role]}</span>
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              The <span className="font-semibold text-slate-900">{sectionName}</span> workspace is restricted to{' '}
              <span className="font-semibold text-slate-900">
                {allowedRoles.map((r) => ROLE_LABELS[r]).join(' or ')}
              </span>{' '}
              accounts to protect property listing integrity.
            </p>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              If you are a landlord, PG manager, or real estate agent, register an account with the{' '}
              <span className="font-semibold text-slate-800">Property Owner / Agent</span> role or request a role update from a Platform Admin.
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="px-4 py-2.5 bg-[#144234] hover:bg-[#1B5441] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors"
              >
                View My Profile
              </button>
              <button
                type="button"
                onClick={() => onNavigate('search')}
                className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
              >
                Browse Properties
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
