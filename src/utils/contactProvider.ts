/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Property } from '../types/property.ts';
import {
  getPropertySourceInfo,
  isApprovedPublicProperty,
  sanitizeProvenanceUrl,
} from './propertySource.ts';

export type DemoProviderType =
  | 'Individual Owner'
  | 'Real-Estate Agent/Broker'
  | 'Builder/Developer'
  | 'PG & Co-Living Operator';

export type ContactSectionMode =
  | 'historical_csv_category'
  | 'demo_provider'
  | 'verified_provider'
  | 'pending_provider';

export type DemoEnquiryActionType = 'enquiry' | 'callback';

export interface PropertyContactState {
  mode: ContactSectionMode;
  sectionTitle: string;
  providerType: DemoProviderType | string;
  contactStatusLabel: string;
  cardLabel: string | null;
  historicalCategoryValue?: string;
  historicalHeadline?: string;
  historicalDisclosure?: string;
  isAuthorizedForPublicContact: boolean;
  isAdminVerified: boolean;
  hasProvidedAuthorizedContact: boolean;
  authorizedContactValue?: string;
  safeSourceUrl?: string;
  sourceName: string;
  allowsDemoEnquiryForm: boolean;
  allowsPortalEnquiryForm: boolean;
  propertyReference: string;
}

export interface DemoEnquiryPayload {
  actionType: DemoEnquiryActionType;
  visitorName: string;
  email: string;
  phone?: string;
  message: string;
  propertyReference: string;
}

export interface DemoEnquiryRecord extends DemoEnquiryPayload {
  id: string;
  propertyId: string;
  providerType: string;
  submittedAt: string;
  deliveryStatus: 'demo_local_only';
  externalNotificationSent: false;
}

export interface DemoEnquirySubmissionResult {
  ok: boolean;
  errors: string[];
  record?: DemoEnquiryRecord;
  successMessage?: string;
  disclosure?: string;
}

export const HISTORICAL_POINT_OF_CONTACT_HEADLINE =
  'Historical Point of Contact: Contact Owner / Contact Agent';

export const HISTORICAL_POINT_OF_CONTACT_DISCLOSURE =
  'Historical 2022 dataset category only. This is not an active contact channel or verified property contact.';

export const DEMO_CONTACT_STATUS_LABEL = 'Demo Contact — Not Connected';

export const DEMO_ENQUIRY_SUCCESS_MESSAGE = 'Demo enquiry submitted successfully';

export const DEMO_ENQUIRY_DISCLOSURE =
  'This is a demonstration only. No real property owner or agent has been contacted, and no email, SMS, phone call, or external notification was sent.';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_DEMO_ENQUIRIES_KEY = 'civicrealms_demo_enquiries_session_v1';

export function resolveProviderTypeForListing(property: Property): DemoProviderType {
  const raw = String(property.specs?.providerType || '').trim().toLowerCase();

  if (raw.includes('builder') || raw.includes('developer')) {
    return 'Builder/Developer';
  }
  if (raw.includes('agent') || raw.includes('broker')) {
    return 'Real-Estate Agent/Broker';
  }
  if (raw.includes('pg') || raw.includes('co-living') || raw.includes('operator') || raw.includes('hostel')) {
    return 'PG & Co-Living Operator';
  }
  if (raw.includes('owner') || raw.includes('landlord')) {
    return 'Individual Owner';
  }

  if (property.category === 'Student PG') {
    return 'PG & Co-Living Operator';
  }
  if (property.category === 'Commercial') {
    return 'Real-Estate Agent/Broker';
  }
  return 'Individual Owner';
}

export function formatPropertyReference(property: Property): string {
  return `${property.id} — ${property.name} (${property.locality})`;
}

export function getPropertyContactState(property: Property): PropertyContactState {
  const sourceInfo = getPropertySourceInfo(property);
  const propertyReference = formatPropertyReference(property);

  if (sourceInfo.isHistorical) {
    const rawHistorical =
      property.specs?.historicalDataset?.pointOfContact?.trim() || 'Contact Owner / Contact Agent';

    return {
      mode: 'historical_csv_category',
      sectionTitle: HISTORICAL_POINT_OF_CONTACT_HEADLINE,
      providerType: 'Historical CSV Category (Inactive)',
      contactStatusLabel: 'Inactive Archival Field (2022 CSV)',
      cardLabel: null,
      historicalCategoryValue: rawHistorical,
      historicalHeadline: HISTORICAL_POINT_OF_CONTACT_HEADLINE,
      historicalDisclosure: HISTORICAL_POINT_OF_CONTACT_DISCLOSURE,
      isAuthorizedForPublicContact: false,
      isAdminVerified: false,
      hasProvidedAuthorizedContact: false,
      sourceName: sourceInfo.sourceName,
      allowsDemoEnquiryForm: false,
      allowsPortalEnquiryForm: false,
      propertyReference,
    };
  }

  if (sourceInfo.isSample) {
    return {
      mode: 'demo_provider',
      sectionTitle: 'Contact Property Provider',
      providerType: resolveProviderTypeForListing(property),
      contactStatusLabel: DEMO_CONTACT_STATUS_LABEL,
      cardLabel: 'Demo Enquiry Available',
      isAuthorizedForPublicContact: false,
      isAdminVerified: false,
      hasProvidedAuthorizedContact: false,
      sourceName: sourceInfo.sourceName,
      allowsDemoEnquiryForm: true,
      allowsPortalEnquiryForm: false,
      propertyReference,
    };
  }

  const isPublicAuthorized = isApprovedPublicProperty(property);
  const isAdminVerified = sourceInfo.isVerifiedListing && isPublicAuthorized;
  const providerType =
    sourceInfo.sourceCategory === 'agent_submitted'
      ? 'Real-Estate Agent/Broker'
      : property.specs?.providerType
        ? resolveProviderTypeForListing(property)
        : property.category === 'Student PG'
          ? 'PG & Co-Living Operator'
          : 'Individual Owner';

  // Authorized direct contact details are ONLY surfaced if the listing is approved for public display AND explicit consent was granted
  const hasProvidedAuthorizedContact = Boolean(
    isPublicAuthorized &&
      property.sourceDetails?.contactConsent === true &&
      sourceInfo.consentedContact
  );

  if (!isAdminVerified) {
    return {
      mode: 'pending_provider',
      sectionTitle: 'Contact Property Provider',
      providerType,
      contactStatusLabel: 'Provider-Submitted Information (Pending Admin Verification)',
      cardLabel: isPublicAuthorized ? null : 'Pending Verification',
      isAuthorizedForPublicContact: isPublicAuthorized,
      isAdminVerified: false,
      hasProvidedAuthorizedContact: false,
      sourceName: sourceInfo.sourceName,
      allowsDemoEnquiryForm: false,
      allowsPortalEnquiryForm: false,
      propertyReference,
    };
  }

  return {
    mode: 'verified_provider',
    sectionTitle: 'Contact Property Provider',
    providerType,
    contactStatusLabel: 'Admin-Verified Information',
    cardLabel: hasProvidedAuthorizedContact ? 'Verified Contact Available' : null,
    isAuthorizedForPublicContact: true,
    isAdminVerified: true,
    hasProvidedAuthorizedContact,
    authorizedContactValue: hasProvidedAuthorizedContact ? sourceInfo.consentedContact : undefined,
    safeSourceUrl: isPublicAuthorized ? sanitizeProvenanceUrl(sourceInfo.sourceUrl) : undefined,
    sourceName: sourceInfo.sourceName,
    allowsDemoEnquiryForm: false,
    allowsPortalEnquiryForm: isPublicAuthorized,
    propertyReference,
  };
}

export function validateDemoEnquiryInput(input: DemoEnquiryPayload): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const visitorName = (input.visitorName || '').trim();
  const email = (input.email || '').trim();
  const phone = (input.phone || '').trim();
  const message = (input.message || '').trim();
  const propertyReference = (input.propertyReference || '').trim();

  if (visitorName.length < 2) {
    errors.push('Visitor name must be at least 2 characters.');
  }
  if (!EMAIL_PATTERN.test(email)) {
    errors.push('Please enter a valid email address.');
  }
  if (phone) {
    const digitsOnly = phone.replace(/[\s\-()+]/g, '');
    if (!/^\d{7,15}$/.test(digitsOnly)) {
      errors.push('Optional phone number must contain 7 to 15 digits.');
    }
  }
  if (message.length < 5) {
    errors.push('Enquiry message must be at least 5 characters.');
  }
  if (!propertyReference) {
    errors.push('Property reference is required.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function submitLocalDemoEnquiry(
  property: Property,
  input: DemoEnquiryPayload
): DemoEnquirySubmissionResult {
  const contactState = getPropertyContactState(property);
  if (contactState.mode === 'historical_csv_category' || !contactState.allowsDemoEnquiryForm) {
    return {
      ok: false,
      errors: [
        'Demo enquiries are only available for illustrative sample/demo listings, never historical CSV records.',
      ],
    };
  }

  const normalizedPayload: DemoEnquiryPayload = {
    actionType: input.actionType === 'callback' ? 'callback' : 'enquiry',
    visitorName: (input.visitorName || '').trim(),
    email: (input.email || '').trim(),
    phone: (input.phone || '').trim(),
    message: (input.message || '').trim(),
    propertyReference: (input.propertyReference || contactState.propertyReference).trim(),
  };

  const validation = validateDemoEnquiryInput(normalizedPayload);
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.errors,
    };
  }

  const record: DemoEnquiryRecord = {
    id: `DEMO-ENQ-${Date.now().toString(36).toUpperCase()}`,
    propertyId: property.id,
    providerType: String(contactState.providerType),
    actionType: normalizedPayload.actionType,
    visitorName: normalizedPayload.visitorName,
    email: normalizedPayload.email,
    ...(normalizedPayload.phone ? { phone: normalizedPayload.phone } : {}),
    message: normalizedPayload.message,
    propertyReference: normalizedPayload.propertyReference,
    submittedAt: new Date().toISOString(),
    deliveryStatus: 'demo_local_only',
    externalNotificationSent: false,
  };

  return {
    ok: true,
    errors: [],
    record,
    successMessage:
      normalizedPayload.actionType === 'callback'
        ? `${DEMO_ENQUIRY_SUCCESS_MESSAGE} (Callback Request)`
        : DEMO_ENQUIRY_SUCCESS_MESSAGE,
    disclosure: DEMO_ENQUIRY_DISCLOSURE,
  };
}

export function loadSessionDemoEnquiries(propertyId: string): DemoEnquiryRecord[] {
  if (typeof window === 'undefined' || !window.sessionStorage) return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_DEMO_ENQUIRIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DemoEnquiryRecord =>
        Boolean(item && typeof item === 'object' && item.propertyId === propertyId)
    );
  } catch {
    return [];
  }
}

export function saveSessionDemoEnquiry(record: DemoEnquiryRecord): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_DEMO_ENQUIRIES_KEY);
    const existing = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing : [];
    window.sessionStorage.setItem(
      SESSION_DEMO_ENQUIRIES_KEY,
      JSON.stringify([record, ...list].slice(0, 30))
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
