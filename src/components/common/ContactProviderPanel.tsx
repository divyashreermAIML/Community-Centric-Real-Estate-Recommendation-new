/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  MessageSquare,
  Phone,
  PhoneCall,
  Send,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { Property } from '../../types/property.ts';
import {
  getPropertyContactState,
  loadSessionDemoEnquiries,
  saveSessionDemoEnquiry,
  submitLocalDemoEnquiry,
  type DemoEnquiryActionType,
  type DemoEnquiryRecord,
} from '../../utils/contactProvider.ts';

interface ContactProviderPanelProps {
  property: Property;
  prefillVisitorName?: string;
  prefillVisitorEmail?: string;
  prefillVisitorPhone?: string;
  onSubmitPortalEnquiry?: (payload: {
    senderName: string;
    senderEmail: string;
    senderPhone?: string;
    message: string;
  }) => Promise<void>;
  onInspectProperty?: (property: Property) => void;
}

export const ContactProviderPanel: React.FC<ContactProviderPanelProps> = ({
  property,
  prefillVisitorName = '',
  prefillVisitorEmail = '',
  prefillVisitorPhone = '',
  onSubmitPortalEnquiry,
  onInspectProperty,
}) => {
  const contactState = getPropertyContactState(property);

  const [demoFormAction, setDemoFormAction] = useState<DemoEnquiryActionType | null>(null);
  const [visitorName, setVisitorName] = useState(prefillVisitorName);
  const [visitorEmail, setVisitorEmail] = useState(prefillVisitorEmail);
  const [visitorPhone, setVisitorPhone] = useState(prefillVisitorPhone);
  const [message, setMessage] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [demoConfirmation, setDemoConfirmation] = useState<{
    title: string;
    disclosure: string;
    record: DemoEnquiryRecord;
  } | null>(null);
  const [sessionHistory, setSessionHistory] = useState<DemoEnquiryRecord[]>([]);

  // Real portal enquiry state (only for approved, verified non-sample listings)
  const [portalFormOpen, setPortalFormOpen] = useState(false);
  const [portalSending, setPortalSending] = useState(false);
  const [portalSuccess, setPortalSuccess] = useState<string | null>(null);
  const [portalError, setPortalError] = useState<string | null>(null);

  useEffect(() => {
    setDemoFormAction(null);
    setValidationErrors([]);
    setDemoConfirmation(null);
    setPortalFormOpen(false);
    setPortalSending(false);
    setPortalSuccess(null);
    setPortalError(null);
    setVisitorName(prefillVisitorName);
    setVisitorEmail(prefillVisitorEmail);
    setVisitorPhone(prefillVisitorPhone);
    setMessage(
      `Hi, I am interested in ${property.name} (${property.locality}). Could you share availability details and schedule a viewing?`
    );
    setSessionHistory(loadSessionDemoEnquiries(property.id));
  }, [property.id, property.name, property.locality, prefillVisitorName, prefillVisitorEmail, prefillVisitorPhone]);

  const openDemoForm = (action: DemoEnquiryActionType) => {
    setDemoFormAction(action);
    setValidationErrors([]);
    setDemoConfirmation(null);
    setMessage(
      action === 'callback'
        ? `Please arrange a demonstration callback regarding ${property.name} (${property.locality}) [${property.id}].`
        : `Hi, I am exploring ${property.name} (${property.locality}) [${property.id}] and would like to know availability and terms.`
    );
  };

  const handleDemoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = submitLocalDemoEnquiry(property, {
      actionType: demoFormAction || 'enquiry',
      visitorName,
      email: visitorEmail,
      phone: visitorPhone,
      message,
      propertyReference: contactState.propertyReference,
    });

    if (!result.ok || !result.record) {
      setValidationErrors(result.errors);
      setDemoConfirmation(null);
      return;
    }

    saveSessionDemoEnquiry(result.record);
    setSessionHistory((prev) => [result.record!, ...prev]);
    setValidationErrors([]);
    setDemoConfirmation({
      title: result.successMessage || 'Demo enquiry submitted successfully',
      disclosure: result.disclosure || '',
      record: result.record,
    });
    setDemoFormAction(null);
  };

  const handlePortalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitPortalEnquiry || portalSending) return;
    setPortalSending(true);
    setPortalError(null);
    setPortalSuccess(null);

    try {
      await onSubmitPortalEnquiry({
        senderName: visitorName,
        senderEmail: visitorEmail,
        senderPhone: visitorPhone,
        message,
      });
      setPortalSuccess(
        'Enquiry recorded in the CivicRealms portal for the authorized property provider.'
      );
      setPortalFormOpen(false);
    } catch (err: any) {
      setPortalError(err?.message || 'Unable to submit enquiry.');
    } finally {
      setPortalSending(false);
    }
  };

  // 1. Historical 2022 CSV Contact Category (Strictly non-clickable & inactive)
  if (contactState.mode === 'historical_csv_category') {
    return (
      <section
        aria-label="Historical Point of Contact"
        className="border border-amber-200 rounded-xl p-4 bg-amber-50/70 space-y-2 text-xs text-amber-950"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{contactState.historicalHeadline}</span>
          </div>
          <span className="text-[11px] font-medium text-amber-900">
            {contactState.contactStatusLabel}
          </span>
        </div>

        <div className="text-xs text-slate-700 bg-white/80 rounded-lg border border-amber-200/80 px-3 py-2 space-y-1">
          <div>
            <span className="text-slate-500">Recorded CSV Category: </span>
            <span className="font-semibold text-slate-900">
              {contactState.historicalCategoryValue}
            </span>
          </div>
          <p className="text-[11px] text-amber-900 font-medium">
            {contactState.historicalDisclosure}
          </p>
        </div>
      </section>
    );
  }

  // 2. Demo / Sample Listing Contact Section (Strictly session-local, zero real outreach)
  if (contactState.mode === 'demo_provider') {
    return (
      <section
        aria-label="Contact Property Provider"
        className="border border-slate-200 rounded-xl p-4 bg-slate-50/80 space-y-3.5 text-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="w-4 h-4 text-[#144234] shrink-0" />
              <h4 className="text-sm font-bold text-slate-900">{contactState.sectionTitle}</h4>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-[11px] font-semibold text-[#0F2744]">
                {contactState.contactStatusLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span>
                Provider Type:{' '}
                <strong className="text-slate-900">{contactState.providerType}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Reference:{' '}
                <span className="font-mono text-slate-800">{property.id}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openDemoForm('enquiry')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#144234] ${
                demoFormAction === 'enquiry'
                  ? 'bg-[#0F2744] text-white'
                  : 'bg-[#144234] hover:bg-[#1B5441] text-white'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Enquiry (Demo)</span>
            </button>

            <button
              type="button"
              onClick={() => openDemoForm('callback')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#144234] ${
                demoFormAction === 'callback'
                  ? 'bg-sky-50 border-[#0F2744] text-[#0F2744]'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#144234]" />
              <span>Request a Callback (Demo)</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-600 bg-white rounded-lg border border-slate-200/80 px-3 py-2 flex items-start gap-2">
          <Info className="w-3.5 h-3.5 text-[#0F2744] shrink-0 mt-0.5" />
          <span>
            Interactive startup prototype contact flow for illustrative sample listings. Real owner or agent phone numbers and email addresses are not exposed, and submissions stay local to this demonstration session.
          </span>
        </p>

        {validationErrors.length > 0 && (
          <div
            role="alert"
            className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-lg text-xs space-y-1"
          >
            <div className="font-semibold">Please complete the required enquiry fields:</div>
            <ul className="list-disc pl-4 space-y-0.5">
              {validationErrors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {demoConfirmation && (
          <div
            role="status"
            className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-lg space-y-1.5"
          >
            <div className="flex items-center gap-1.5 font-bold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{demoConfirmation.title}</span>
            </div>
            <p className="text-[11px] text-emerald-900 leading-relaxed">
              {demoConfirmation.disclosure}
            </p>
            <div className="text-[11px] font-mono text-emerald-800 pt-1 border-t border-emerald-200/70">
              Ref: {demoConfirmation.record.propertyReference} · Mode:{' '}
              {demoConfirmation.record.actionType === 'callback'
                ? 'Callback Demo'
                : 'Enquiry Demo'}{' '}
              ({demoConfirmation.record.id})
            </div>
          </div>
        )}

        {demoFormAction !== null && (
          <form
            onSubmit={handleDemoSubmit}
            noValidate
            className="space-y-3 p-3.5 rounded-lg bg-white border border-slate-200"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="font-semibold text-slate-900">
                {demoFormAction === 'callback'
                  ? 'Request a Callback (Demo Form)'
                  : 'Send Enquiry (Demo Form)'}
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                {contactState.providerType} · {contactState.contactStatusLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-slate-700">Visitor Name *</span>
                <input
                  type="text"
                  required
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-slate-700">Email Address *</span>
                <input
                  type="email"
                  required
                  value={visitorEmail}
                  onChange={(e) => setVisitorEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-slate-700">
                  Phone Number (Optional)
                </span>
                <input
                  type="tel"
                  value={visitorPhone}
                  onChange={(e) => setVisitorPhone(e.target.value)}
                  placeholder="+91-98XXXXXXXX (optional)"
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-slate-700">
                  Property Reference
                </span>
                <input
                  type="text"
                  readOnly
                  value={contactState.propertyReference}
                  className="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-700"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-slate-700">Enquiry Message *</span>
              <textarea
                rows={3}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share questions about move-in timeline, deposit assumptions, or viewing schedule..."
                className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">
                Session demonstration only — no real email, SMS, or external message is sent.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDemoFormAction(null);
                    setValidationErrors([]);
                  }}
                  className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#144234] hover:bg-[#1B5441] text-white font-semibold rounded-lg text-xs inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {demoFormAction === 'callback'
                      ? 'Submit Callback Request (Demo)'
                      : 'Submit Enquiry (Demo)'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}

        {sessionHistory.length > 0 && (
          <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-700">
              Session Demo Activity ({sessionHistory.length}) — Local Demonstration Log Only
            </div>
            <div className="space-y-1">
              {sessionHistory.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="px-2.5 py-1.5 rounded bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600"
                >
                  <span className="truncate">
                    <strong className="text-slate-800">{item.visitorName}</strong> ·{' '}
                    {item.actionType === 'callback' ? 'Callback (Demo)' : 'Enquiry (Demo)'} ·{' '}
                    <span className="font-mono">{item.propertyReference}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono shrink-0">
                    Local Session Only
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  // 3. Provider-Submitted Pending / Unauthorized Listing (Contact withheld until admin verification & consent)
  if (contactState.mode === 'pending_provider') {
    return (
      <section
        aria-label="Provider-Submitted Contact Status"
        className="border border-amber-200 rounded-xl p-4 bg-amber-50/70 space-y-2 text-xs text-amber-950"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{contactState.sectionTitle}</span>
          </div>
          <span className="text-[11px] font-semibold text-amber-900">
            {contactState.contactStatusLabel}
          </span>
        </div>
        <div className="text-[11px] text-slate-700 space-y-1">
          <div>
            Submitted Role: <strong>{contactState.providerType}</strong> · Source:{' '}
            <strong>{contactState.sourceName}</strong>
          </div>
          <p className="text-amber-900">
            Provider-submitted listing and contact details have not yet been authorized by administration for public contact display. Private user and account contact records are strictly withheld.
          </p>
        </div>
      </section>
    );
  }

  // 4. Approved & Admin-Verified Provider Listing
  return (
    <section
      aria-label="Contact Property Provider"
      className="border border-emerald-200 rounded-xl p-4 bg-emerald-50/50 space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
            <h4 className="text-sm font-bold text-slate-900">{contactState.sectionTitle}</h4>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-[11px] font-semibold text-emerald-800 inline-flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              <span>{contactState.contactStatusLabel}</span>
            </span>
          </div>
          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Provider Type: <strong className="text-slate-900">{contactState.providerType}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Collected Source: <strong className="text-slate-800">{contactState.sourceName}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {contactState.safeSourceUrl && (
            <a
              href={contactState.safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 text-xs font-semibold bg-[#144234] hover:bg-[#1B5441] text-white rounded-lg transition-colors inline-flex items-center gap-1.5"
            >
              <span>Open Original Source</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {onSubmitPortalEnquiry && !portalFormOpen && contactState.allowsPortalEnquiryForm && (
            <button
              type="button"
              onClick={() => setPortalFormOpen(true)}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-emerald-300 text-[#144234] hover:bg-emerald-50 rounded-lg transition-colors inline-flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Send Portal Enquiry</span>
            </button>
          )}

          {!onSubmitPortalEnquiry && onInspectProperty && (
            <button
              type="button"
              onClick={() => onInspectProperty(property)}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-emerald-300 text-[#144234] hover:bg-emerald-50 rounded-lg transition-colors inline-flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Open Listing &amp; Portal Enquiry</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-lg bg-white border border-emerald-200/70">
        <div className="flex items-start gap-2">
          <Phone className="w-3.5 h-3.5 text-[#144234] shrink-0 mt-0.5" />
          <div>
            <span className="text-slate-500 block text-[11px]">
              Authorized Provider Contact (Public Display):
            </span>
            {contactState.hasProvidedAuthorizedContact && contactState.authorizedContactValue ? (
              <span className="font-mono font-semibold text-[#144234]">
                {contactState.authorizedContactValue} (Consent Granted · Admin-Verified)
              </span>
            ) : (
              <span className="text-amber-800 font-medium">
                Withheld — explicit public contact consent not granted by provider
              </span>
            )}
          </div>
        </div>
        <div className="text-[11px] text-slate-600">
          <span className="text-slate-500 block">Distinction Notice:</span>
          <span>
            Admin-verified listing attributes are confirmed by moderation; private personal account credentials are never displayed publicly.
          </span>
        </div>
      </div>

      {portalSuccess && (
        <div className="p-2.5 bg-emerald-100/80 border border-emerald-300 text-emerald-950 rounded-lg text-xs font-medium">
          {portalSuccess}
        </div>
      )}

      {portalError && (
        <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs font-medium">
          {portalError}
        </div>
      )}

      {portalFormOpen && onSubmitPortalEnquiry && (
        <form
          onSubmit={handlePortalSubmit}
          className="space-y-3 p-3 rounded-lg bg-white border border-emerald-200 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
              placeholder="Your Full Name *"
              className="p-2 rounded-lg border border-slate-300 bg-white"
            />
            <input
              type="email"
              required
              value={visitorEmail}
              onChange={(e) => setVisitorEmail(e.target.value)}
              placeholder="Your Email *"
              className="p-2 rounded-lg border border-slate-300 bg-white"
            />
            <input
              type="text"
              value={visitorPhone}
              onChange={(e) => setVisitorPhone(e.target.value)}
              placeholder="Phone (Optional)"
              className="p-2 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <textarea
            rows={2}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Questions about availability or inspection..."
            className="w-full p-2 rounded-lg border border-slate-300 bg-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPortalFormOpen(false)}
              className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={portalSending}
              className="px-4 py-1.5 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-lg flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{portalSending ? 'Sending...' : 'Submit Portal Enquiry'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
