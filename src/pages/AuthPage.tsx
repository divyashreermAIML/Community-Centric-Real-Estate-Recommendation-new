/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ShieldCheck,
  LogIn,
  UserPlus,
  Eye,
  EyeOff,
  Building2,
  User,
  KeyRound,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BENGALURU_LOCALITIES } from '../data/initialProperties';
import type { ProviderAccountType, UserPersona } from '../types/auth';

interface AuthPageProps {
  onNavigate: (tab: string) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onNavigate }) => {
  const { login, register, adminInviteConfigured } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<'user' | 'owner' | 'admin'>('user');
  const [providerAccountType, setProviderAccountType] =
    useState<ProviderAccountType>('Individual Owner');
  const [persona, setPersona] = useState<UserPersona>('Student');
  const [preferredLocality, setPreferredLocality] = useState('Koramangala');
  const [phone, setPhone] = useState('');
  const [organizationOrCollege, setOrganizationOrCollege] = useState('');
  const [adminInviteCode, setAdminInviteCode] = useState('');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    const res = await login({
      email: loginEmail.trim(),
      password: loginPassword,
    });

    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }

    setSuccessMsg(`Welcome back, ${res.user?.fullName}.`);
    if (res.user?.role === 'owner' || res.user?.role === 'admin') {
      onNavigate('manage');
    } else {
      onNavigate('home');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (regPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const res = await register({
      fullName: fullName.trim(),
      email: regEmail.trim(),
      password: regPassword,
      role,
      providerAccountType: role === 'owner' ? providerAccountType : undefined,
      persona,
      preferredLocality,
      phone: phone.trim() || undefined,
      organizationOrCollege: organizationOrCollege.trim() || undefined,
      adminInviteCode: role === 'admin' ? adminInviteCode.trim() : undefined,
    });

    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }

    setSuccessMsg(`Account created successfully for ${res.user?.fullName}.`);
    if (res.user?.role === 'owner' || res.user?.role === 'admin') {
      onNavigate('manage');
    } else {
      onNavigate('home');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Informational Column */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#144234]/10 text-[#144234] text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Role-Based Access & Profiles</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              CivicRealms BLR Account Portal
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in or register to unlock personalized Bengaluru housing preferences, manage property listings as an owner or agent, or administer platform verification.
            </p>
          </div>

          <div className="space-y-3">
            {[
              {
                title: 'Property Seeker (User)',
                desc: 'Save personal persona, Bengaluru locality preferences, and run tailored MCDA recommendations.',
                icon: User,
              },
              {
                title: 'Property Owner / Agent',
                desc: 'Access the Property Management workspace to publish, edit, and maintain residential, commercial, and PG listings.',
                icon: Building2,
              },
              {
                title: 'Platform Admin',
                desc: 'Manage user roles, audit verification statuses, and oversee catalog integrity (requires server invite code).',
                icon: KeyRound,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#144234]/10 text-[#144234] flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900">{item.title}</div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`py-3.5 text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#144234] border-b-2 border-[#144234]'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`py-3.5 text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#144234] border-b-2 border-[#144234]'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              <span>Create Account</span>
            </button>
          </div>

          <div className="p-6 space-y-5">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700 block">Email Address *</label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#144234]/20 focus:border-[#144234]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700 block">Password *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full p-2.5 pr-10 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#144234]/20 focus:border-[#144234]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{submitting ? 'Signing In...' : 'Sign In to Account'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-4 text-xs">
                {/* Role Selection */}
                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-700 block">Account Role *</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'user' as const, label: 'Property Seeker' },
                      { id: 'owner' as const, label: 'Owner / Agent' },
                      { id: 'admin' as const, label: 'Platform Admin' },
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRole(r.id)}
                        className={`p-2.5 rounded-lg border text-center font-semibold transition-all ${
                          role === r.id
                            ? 'bg-[#144234] text-white border-[#144234] shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                {role === 'owner' && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <label className="font-semibold text-slate-700 block">
                      Provider Account Type *
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          'Individual Owner',
                          'Real-Estate Agent / Broker',
                          'Builder / Developer',
                          'PG & Co-Living Operator',
                        ] as const
                      ).map((ptype) => (
                        <button
                          key={ptype}
                          type="button"
                          onClick={() => setProviderAccountType(ptype)}
                          className={`p-2 rounded-lg border text-left font-medium transition-colors ${
                            providerAccountType === ptype
                              ? 'bg-[#144234] text-white border-[#144234]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {ptype}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {role === 'admin' && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="text-[11px] text-amber-900 font-medium">
                      Admin registration requires the server-configured <span className="font-mono font-semibold">ADMIN_INVITE_CODE</span> environment variable.
                      {!adminInviteConfigured && ' (Currently not configured in server environment.)'}
                    </div>
                    <input
                      type="password"
                      required
                      value={adminInviteCode}
                      onChange={(e) => setAdminInviteCode(e.target.value)}
                      placeholder="Enter server ADMIN_INVITE_CODE"
                      className="w-full p-2 rounded-lg border border-amber-300 bg-white text-slate-900 font-mono"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Full Name *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ananya Rao"
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Email Address *</label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Password * <span className="text-slate-400 font-normal">(min 8 chars, letter + number)</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Create strong password"
                        className="w-full p-2.5 pr-9 rounded-lg border border-slate-300 text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Confirm Password *</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Primary Persona <span className="text-slate-400 font-normal">(preference default)</span>
                    </label>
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
                    <p className="text-[11px] text-slate-500">
                      Only pre-fills MCDA recommendation defaults. All Residential, Commercial, and PG pages remain fully accessible.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Target Bengaluru Locality</label>
                    <select
                      value={preferredLocality}
                      onChange={(e) => setPreferredLocality(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                    >
                      {BENGALURU_LOCALITIES.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Phone Number (Optional)</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      {role === 'owner' ? 'Agency / Property Group' : 'College / Workplace (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={organizationOrCollege}
                      onChange={(e) => setOrganizationOrCollege(e.target.value)}
                      placeholder={
                        role === 'owner'
                          ? 'e.g. Koramangala Estates'
                          : 'e.g. Christ University / Manyata'
                      }
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
