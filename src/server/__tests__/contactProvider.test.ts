/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  DEMO_CONTACT_STATUS_LABEL,
  DEMO_ENQUIRY_SUCCESS_MESSAGE,
  getPropertyContactState,
  HISTORICAL_POINT_OF_CONTACT_DISCLOSURE,
  HISTORICAL_POINT_OF_CONTACT_HEADLINE,
  resolveProviderTypeForListing,
  submitLocalDemoEnquiry,
  validateDemoEnquiryInput,
} from '../../utils/contactProvider.ts';
import {
  getFullMarketplaceFallbackProperties,
  getMarketplaceSampleProperties,
  getStoredProperties,
} from '../../utils/storage.ts';
import {
  mapBengaluruCsvRowToProperty,
  processBengaluruDataset,
} from '../bengaluruDataset.ts';
import { getCurrentMarketSummary } from '../currentMarketDataset.ts';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { ContactProviderPanel } from '../../components/common/ContactProviderPanel.tsx';
import { PropertyCard } from '../../components/common/PropertyCard.tsx';
import { PropertyModal } from '../../components/common/PropertyModal.tsx';
import { PropertyIntelligencePage } from '../../pages/PropertyIntelligencePage.tsx';
import { HistoricalInsightsPage } from '../../pages/HistoricalInsightsPage.tsx';
import type { Property } from '../../types/property.ts';

test('Contact Property Provider, Historical CSV Category Disclosure & Provider Privacy Suite', async (t) => {
  const fullCatalog = getFullMarketplaceFallbackProperties();
  const sampleCore = getStoredProperties();
  const marketplaceExpansion = getMarketplaceSampleProperties();

  const historicalOwnerRow = mapBengaluruCsvRowToProperty({
    postedOn: '2022-05-14',
    bhk: 2,
    rent: 26000,
    size: 1120,
    floor: '2 out of 4',
    areaType: 'Super Area',
    areaLocality: 'Koramangala 4th Block',
    city: 'Bangalore',
    furnishingStatus: 'Semi-Furnished',
    tenantPreferred: 'Bachelors/Family',
    bathroom: 2,
    pointOfContact: 'Contact Owner',
  });

  const historicalAgentRow = mapBengaluruCsvRowToProperty({
    postedOn: '2022-06-08',
    bhk: 3,
    rent: 42000,
    size: 1650,
    floor: '4 out of 6',
    areaType: 'Super Area',
    areaLocality: 'Indiranagar',
    city: 'Bangalore',
    furnishingStatus: 'Furnished',
    tenantPreferred: 'Family',
    bathroom: 3,
    pointOfContact: 'Contact Agent',
  });

  await t.test('1. Historical CSV Point of Contact renders as non-clickable inactive disclosure and cannot be converted into active enquiry', () => {
    for (const hist of [historicalOwnerRow, historicalAgentRow]) {
      const state = getPropertyContactState(hist);
      assert.equal(state.mode, 'historical_csv_category');
      assert.equal(state.allowsDemoEnquiryForm, false);
      assert.equal(state.allowsPortalEnquiryForm, false);
      assert.equal(state.hasProvidedAuthorizedContact, false);
      assert.equal(state.cardLabel, null);
      assert.equal(state.historicalHeadline, HISTORICAL_POINT_OF_CONTACT_HEADLINE);
      assert.equal(state.historicalDisclosure, HISTORICAL_POINT_OF_CONTACT_DISCLOSURE);

      const panelHtml = renderToStaticMarkup(
        React.createElement(ContactProviderPanel, { property: hist })
      );
      assert.ok(panelHtml.includes(HISTORICAL_POINT_OF_CONTACT_HEADLINE));
      assert.ok(panelHtml.includes(HISTORICAL_POINT_OF_CONTACT_DISCLOSURE));
      assert.ok(panelHtml.includes(hist.specs.historicalDataset!.pointOfContact));
      assert.equal(panelHtml.includes('<a '), false);
      assert.equal(panelHtml.includes('Send Enquiry'), false);
      assert.equal(panelHtml.includes('Request a Callback'), false);

      const modalHtml = renderToStaticMarkup(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(PropertyModal, {
            property: hist,
            onClose: () => {},
          })
        )
      );
      assert.ok(modalHtml.includes(HISTORICAL_POINT_OF_CONTACT_HEADLINE));
      assert.ok(modalHtml.includes(HISTORICAL_POINT_OF_CONTACT_DISCLOSURE));

      const cardHtml = renderToStaticMarkup(
        React.createElement(PropertyCard, {
          property: hist,
          onSelect: () => {},
        })
      );
      assert.equal(cardHtml.includes('Demo Enquiry Available'), false);

      // Programmatic guard blocks submitting demo enquiries against historical rows
      const attempt = submitLocalDemoEnquiry(hist, {
        actionType: 'enquiry',
        visitorName: 'Test Visitor',
        email: 'visitor@example.com',
        message: 'Trying to contact historical listing',
        propertyReference: hist.id,
      });
      assert.equal(attempt.ok, false);
    }

    const histInsightsHtml = renderToStaticMarkup(
      React.createElement(HistoricalInsightsPage, {
        initialData: {
          source: 'local-csv-fallback',
          totalCount: 2,
          notice: 'Historical dataset: April–July 2022.',
          records: [
            {
              id: historicalOwnerRow.id,
              postedOn: '2022-05-14',
              bhk: 2,
              rent: 26000,
              sizeSqFt: 1120,
              floor: '2 out of 4',
              areaType: 'Super Area',
              locality: 'Koramangala 4th Block',
              furnishingStatus: 'Semi-Furnished',
              tenantPreferred: 'Bachelors/Family',
              bathrooms: 2,
              pointOfContact: 'Contact Owner',
            },
            {
              id: historicalAgentRow.id,
              postedOn: '2022-06-08',
              bhk: 3,
              rent: 42000,
              sizeSqFt: 1650,
              floor: '4 out of 6',
              areaType: 'Super Area',
              locality: 'Indiranagar',
              furnishingStatus: 'Furnished',
              tenantPreferred: 'Family',
              bathrooms: 3,
              pointOfContact: 'Contact Agent',
            },
          ],
        },
      })
    );
    assert.ok(histInsightsHtml.includes(HISTORICAL_POINT_OF_CONTACT_HEADLINE));
    assert.ok(histInsightsHtml.includes(HISTORICAL_POINT_OF_CONTACT_DISCLOSURE));
  });

  await t.test('2. Demo listings render Contact Property Provider across modal, intelligence page, and uncluttered cards', () => {
    const residentialSample = fullCatalog.find((p) => p.id === 'PROP-BLR-005')!;
    const pgSample = fullCatalog.find((p) => p.id === 'PROP-BLR-001')!;
    const agentSample = fullCatalog.find((p) => p.id === 'DEMO-MKT-004')!;
    const builderSample = fullCatalog.find((p) => p.id === 'DEMO-MKT-001')!;

    assert.equal(resolveProviderTypeForListing(residentialSample), 'Individual Owner');
    assert.equal(resolveProviderTypeForListing(pgSample), 'PG & Co-Living Operator');
    assert.equal(resolveProviderTypeForListing(agentSample), 'Real-Estate Agent/Broker');
    assert.equal(resolveProviderTypeForListing(builderSample), 'Builder/Developer');

    const demoState = getPropertyContactState(builderSample);
    assert.equal(demoState.mode, 'demo_provider');
    assert.equal(demoState.sectionTitle, 'Contact Property Provider');
    assert.equal(demoState.contactStatusLabel, DEMO_CONTACT_STATUS_LABEL);
    assert.equal(demoState.cardLabel, 'Demo Enquiry Available');
    assert.equal(demoState.hasProvidedAuthorizedContact, false);
    assert.equal(demoState.authorizedContactValue, undefined);

    const cardHtml = renderToStaticMarkup(
      React.createElement(PropertyCard, {
        property: builderSample,
        onSelect: () => {},
      })
    );
    assert.ok(cardHtml.includes('Demo Enquiry Available'));

    const modalHtml = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(PropertyModal, {
          property: agentSample,
          onClose: () => {},
        })
      )
    );
    assert.ok(modalHtml.includes('Contact Property Provider'));
    assert.ok(modalHtml.includes(DEMO_CONTACT_STATUS_LABEL));
    assert.ok(modalHtml.includes('Real-Estate Agent/Broker'));
    assert.ok(modalHtml.includes('Send Enquiry (Demo)'));
    assert.ok(modalHtml.includes('Request a Callback (Demo)'));

    const intelHtml = renderToStaticMarkup(
      React.createElement(PropertyIntelligencePage, {
        properties: fullCatalog,
        selectedProperty: pgSample,
        onSelectProperty: () => {},
      })
    );
    assert.ok(intelHtml.includes('Contact Property Provider'));
    assert.ok(intelHtml.includes(DEMO_CONTACT_STATUS_LABEL));
    assert.ok(intelHtml.includes('PG &amp; Co-Living Operator'));
    assert.ok(intelHtml.includes('Send Enquiry (Demo)'));
    assert.ok(intelHtml.includes('Request a Callback (Demo)'));
  });

  await t.test('3. Demo enquiry validates required fields, submits locally with explicit disclosure, and makes zero external calls', () => {
    const demoProp = fullCatalog.find((p) => p.id === 'DEMO-BLR-015')!;

    const badValidation = validateDemoEnquiryInput({
      actionType: 'enquiry',
      visitorName: 'A',
      email: 'not-an-email',
      phone: '12',
      message: 'hi',
      propertyReference: '',
    });
    assert.equal(badValidation.valid, false);
    assert.ok(badValidation.errors.length >= 4);

    // Ensure global fetch is never called by submitLocalDemoEnquiry
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('Demo enquiry must never perform network calls');
    }) as typeof fetch;

    try {
      const enquiryOut = submitLocalDemoEnquiry(demoProp, {
        actionType: 'enquiry',
        visitorName: 'Ananya Rao',
        email: 'ananya.rao@example.com',
        phone: '+91-9845012345',
        message: 'Interested in scheduling a weekend visit for this 2 BHK demo unit.',
        propertyReference: `${demoProp.id} — ${demoProp.name} (${demoProp.locality})`,
      });
      assert.equal(enquiryOut.ok, true);
      assert.equal(enquiryOut.successMessage, DEMO_ENQUIRY_SUCCESS_MESSAGE);
      assert.match(enquiryOut.disclosure || '', /no real property owner or agent has been contacted/i);
      assert.equal(enquiryOut.record?.deliveryStatus, 'demo_local_only');
      assert.equal(enquiryOut.record?.externalNotificationSent, false);

      const callbackOut = submitLocalDemoEnquiry(demoProp, {
        actionType: 'callback',
        visitorName: 'Karthik M',
        email: 'karthik.m@example.com',
        message: 'Please arrange a demo callback regarding deposit options.',
        propertyReference: `${demoProp.id} — ${demoProp.name} (${demoProp.locality})`,
      });
      assert.equal(callbackOut.ok, true);
      assert.ok((callbackOut.successMessage || '').includes(DEMO_ENQUIRY_SUCCESS_MESSAGE));
      assert.equal(callbackOut.record?.actionType, 'callback');
      assert.equal(callbackOut.record?.externalNotificationSent, false);
      assert.equal(fetchCalls, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test('4. Verified and pending provider listings enforce consent, public authorization, distinction, and account privacy', () => {
    const baseGenuine: Property = {
      ...fullCatalog.find((p) => p.id === 'PROP-BLR-001')!,
      id: 'GEN-BLR-PRIVACY-01',
      ownerId: 'private-owner-user-uuid-12345',
      name: 'Genuine Authorized Koramangala Apartment',
      dataSourceType: 'verified',
      isSample: false,
      isCustomAdded: true,
      approvalStatus: 'approved',
      isPublished: true,
      isPrivate: false,
      verificationStatus: 'Verified',
      sourceDetails: {
        sourceCategory: 'verified_source',
        sourceName: 'Verified Owner Listing Partner',
        submitterType: 'verified_partner',
        isGenuineManualImport: true,
        contactConsent: true,
        contactInfo: '+91-9876500099',
      },
    };

    // Pending listing must NEVER expose contact details even if contactInfo was supplied
    const pendingListing: Property = {
      ...baseGenuine,
      id: 'GEN-BLR-PENDING-01',
      approvalStatus: 'pending',
      isPublished: false,
      verificationStatus: 'Pending Audit',
      sourceDetails: {
        ...baseGenuine.sourceDetails!,
        sourceCategory: 'owner_submitted',
        submitterType: 'owner',
      },
    };
    const pendingState = getPropertyContactState(pendingListing);
    assert.equal(pendingState.mode, 'pending_provider');
    assert.equal(pendingState.isAdminVerified, false);
    assert.equal(pendingState.isAuthorizedForPublicContact, false);
    assert.equal(pendingState.hasProvidedAuthorizedContact, false);
    assert.equal(pendingState.authorizedContactValue, undefined);

    const pendingHtml = renderToStaticMarkup(
      React.createElement(ContactProviderPanel, { property: pendingListing })
    );
    assert.ok(pendingHtml.includes('Provider-Submitted Information (Pending Admin Verification)'));
    assert.equal(pendingHtml.includes('+91-9876500099'), false);
    assert.equal(pendingHtml.includes('private-owner-user-uuid-12345'), false);

    // Verified listing WITHOUT explicit consent withholds contactInfo cleanly
    const verifiedNoConsent: Property = {
      ...baseGenuine,
      id: 'GEN-BLR-NOCONSENT-01',
      sourceDetails: {
        ...baseGenuine.sourceDetails!,
        contactConsent: false,
        contactInfo: '+91-9876500099',
      },
    };
    const noConsentState = getPropertyContactState(verifiedNoConsent);
    assert.equal(noConsentState.mode, 'verified_provider');
    assert.equal(noConsentState.isAdminVerified, true);
    assert.equal(noConsentState.hasProvidedAuthorizedContact, false);
    assert.equal(noConsentState.authorizedContactValue, undefined);

    const noConsentHtml = renderToStaticMarkup(
      React.createElement(ContactProviderPanel, { property: verifiedNoConsent })
    );
    assert.ok(noConsentHtml.includes('Admin-Verified Information'));
    assert.ok(noConsentHtml.includes('Withheld'));
    assert.equal(noConsentHtml.includes('+91-9876500099'), false);

    // Approved + Admin-Verified WITH consent exposes ONLY authorized public contact (never ownerId)
    const verifiedWithConsentState = getPropertyContactState(baseGenuine);
    assert.equal(verifiedWithConsentState.mode, 'verified_provider');
    assert.equal(verifiedWithConsentState.isAdminVerified, true);
    assert.equal(verifiedWithConsentState.hasProvidedAuthorizedContact, true);
    assert.equal(verifiedWithConsentState.authorizedContactValue, '+91-9876500099');

    const verifiedHtml = renderToStaticMarkup(
      React.createElement(ContactProviderPanel, { property: baseGenuine })
    );
    assert.ok(verifiedHtml.includes('Admin-Verified Information'));
    assert.ok(verifiedHtml.includes('+91-9876500099'));
    assert.equal(verifiedHtml.includes('private-owner-user-uuid-12345'), false);
  });

  await t.test('5. Original sample, marketplace expansion, 879 historical CSV, and 491 RentWise records remain untouched', async () => {
    assert.equal(sampleCore.length, 49);
    assert.equal(marketplaceExpansion.length, 12);
    assert.equal(fullCatalog.length, 61);
    assert.equal(processBengaluruDataset({ writeCleanedCsv: false }).cleanedRows.length, 879);
    const marketSummary = await getCurrentMarketSummary();
    assert.equal(marketSummary.validationStats.validSnapshotRows, 491);
  });
});
