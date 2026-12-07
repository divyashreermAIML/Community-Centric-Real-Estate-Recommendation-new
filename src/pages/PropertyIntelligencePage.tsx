/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  Calculator,
  TrendingUp,
  Home,
  KeyRound,
  Building2,
  AlertTriangle,
  CheckCircle2,
  Info,
  ArrowUpRight,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import type { Property } from '../types/property';
import {
  calculateBuyerFinancialEstimate,
  calculateInvestorRoiModel,
  findComparablePropertiesForIntelligence,
} from '../utils/investmentRoi';
import {
  formatInrCompact,
  getDisplayPriceInfo,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from '../utils/marketplaceHelpers';
import { buildLocalityIntelligenceSnapshot } from '../utils/localityIntelligence';
import {
  getPropertySourceInfo,
  isApprovedPublicProperty,
  isHistoricalDatasetProperty,
} from '../utils/propertySource';
import { resolveProviderTypeForListing } from '../utils/contactProvider';
import { fetchCurrentMarketFromApi, fetchMlModelInfoFromApi, type CurrentMarketApiResponse, type MlModelInfoResponse } from '../utils/storage';
import {
  InteractiveAiRentPredictor,
  PropertyMlPredictionPanel,
} from '../components/common/AiRentalPricePredictionCard';
import {
  getDefaultDepositMultiplierMonths,
  getPropertyDemoEnrichment,
  PROVENANCE_STATE_META,
} from '../utils/demoEnrichment';
import { ProvenanceLegend } from '../components/common/ProvenanceLegend';
import { ContactProviderPanel } from '../components/common/ContactProviderPanel';

interface PropertyIntelligencePageProps {
  properties: Property[];
  selectedProperty?: Property | null;
  onSelectProperty: (prop: Property) => void;
}

type WorkbenchTab = 'buyer' | 'renter' | 'investor' | 'provider';

interface CompletenessCheckItem {
  label: string;
  passed: boolean;
  detail: string;
}

export const PropertyIntelligencePage: React.FC<PropertyIntelligencePageProps> = ({
  properties,
  selectedProperty: externalProperty,
  onSelectProperty,
}) => {
  const activeProperties = useMemo(
    () =>
      properties.filter(
        (p) => isApprovedPublicProperty(p) && !isHistoricalDatasetProperty(p)
      ),
    [properties]
  );

  const defaultBuyProp =
    activeProperties.find((p) => resolveTransactionType(p) === 'Buy') || activeProperties[0];

  const [selectedId, setSelectedId] = useState<string>(
    externalProperty?.id || defaultBuyProp?.id || ''
  );
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(
    externalProperty && resolveTransactionType(externalProperty) === 'Rent' ? 'renter' : 'buyer'
  );
  const [mlModelInfo, setMlModelInfo] = useState<MlModelInfoResponse | null>(null);
  const [marketSummary, setMarketSummary] = useState<CurrentMarketApiResponse | null>(null);
  const [depositMultiplierMonths, setDepositMultiplierMonths] = useState<number>(3);

  useEffect(() => {
    if (externalProperty) {
      setSelectedId(externalProperty.id);
      setActiveTab(resolveTransactionType(externalProperty) === 'Rent' ? 'renter' : 'buyer');
    }
  }, [externalProperty?.id]);

  useEffect(() => {
    fetchMlModelInfoFromApi().then(setMlModelInfo).catch(() => {});
    fetchCurrentMarketFromApi().then(setMarketSummary).catch(() => {});
  }, []);

  const targetProperty =
    activeProperties.find((p) => p.id === selectedId) || defaultBuyProp || null;

  useEffect(() => {
    if (!targetProperty) return;
    const derived =
      targetProperty.rent > 0 && targetProperty.deposit > 0
        ? Math.max(1, Math.min(12, Math.round((targetProperty.deposit / targetProperty.rent) * 10) / 10))
        : getDefaultDepositMultiplierMonths(targetProperty);
    setDepositMultiplierMonths(derived);
  }, [targetProperty?.id]);

  const targetTx = targetProperty ? resolveTransactionType(targetProperty) : 'Rent';
  const targetMktCat = targetProperty
    ? resolveMarketplaceCategory(targetProperty)
    : 'Residential Apartments';
  const targetPriceInfo = targetProperty ? getDisplayPriceInfo(targetProperty) : null;
  const targetEnrichment = targetProperty
    ? getPropertyDemoEnrichment(targetProperty, { depositMultiplierMonths })
    : null;
  const targetSourceInfo = targetProperty ? getPropertySourceInfo(targetProperty) : null;
  const targetProviderType = targetProperty ? resolveProviderTypeForListing(targetProperty) : null;

  const isPlotOrLand = targetMktCat === 'Plots & Land';
  const hasIndicativeRent = Boolean(
    targetProperty &&
      targetProperty.rent > 100 &&
      !(targetTx === 'Buy' && isPlotOrLand)
  );

  const defaultPurchasePrice =
    targetProperty && targetTx === 'Buy' && Number(targetProperty.specs?.salePriceInr) > 0
      ? Number(targetProperty.specs!.salePriceInr)
      : targetProperty && targetProperty.rent > 100
        ? Math.max(4500000, Math.round(targetProperty.rent * 260))
        : 12000000;

  // Buyer Calculator state
  const [buyerPrice, setBuyerPrice] = useState<number>(defaultPurchasePrice);
  const [buyerDownPaymentPct, setBuyerDownPaymentPct] = useState<number>(20);
  const [buyerRatePct, setBuyerRatePct] = useState<number>(8.6);
  const [buyerTenureYrs, setBuyerTenureYrs] = useState<number>(20);

  // Investor ROI Calculator state
  const [invPrice, setInvPrice] = useState<number>(defaultPurchasePrice);
  const [invDownPaymentPct, setInvDownPaymentPct] = useState<number>(25);
  const [invRatePct, setInvRatePct] = useState<number>(8.6);
  const [invTenureYrs, setInvTenureYrs] = useState<number>(20);
  const [invMonthlyRent, setInvMonthlyRent] = useState<number>(
    targetProperty?.rent && targetProperty.rent > 1000 ? targetProperty.rent : 45000
  );
  const [invOccupancyPct, setInvOccupancyPct] = useState<number>(92);
  const [invAnnualExpenses, setInvAnnualExpenses] = useState<number>(48000);
  const [invAppreciationPct, setInvAppreciationPct] = useState<number>(6.5);

  // Provider estimator state
  const [providerLocality, setProviderLocality] = useState<string>(
    targetProperty?.locality || 'Koramangala'
  );

  useEffect(() => {
    if (!targetProperty) return;
    const isBuy = resolveTransactionType(targetProperty) === 'Buy';
    const nextPrice =
      isBuy && Number(targetProperty.specs?.salePriceInr) > 0
        ? Number(targetProperty.specs!.salePriceInr)
        : Math.max(4500000, targetProperty.rent * 260);
    setBuyerPrice(nextPrice);
    setInvPrice(nextPrice);
    setInvMonthlyRent(
      targetProperty.rent > 1000
        ? targetProperty.rent
        : Math.max(18000, Math.round(nextPrice * 0.0038))
    );
    setProviderLocality(targetProperty.locality);
  }, [targetProperty?.id]);

  const buyerEstimate = useMemo(
    () =>
      calculateBuyerFinancialEstimate({
        propertyPriceInr: buyerPrice,
        downPaymentPercent: buyerDownPaymentPct,
        annualInterestRatePercent: buyerRatePct,
        tenureYears: buyerTenureYrs,
        areaSqFt: targetProperty?.specs?.areaSqFt,
      }),
    [buyerPrice, buyerDownPaymentPct, buyerRatePct, buyerTenureYrs, targetProperty?.specs?.areaSqFt]
  );

  const buyerStampDutyRatePct =
    buyerEstimate.propertyPriceInr >= 4500000
      ? 5
      : buyerEstimate.propertyPriceInr >= 2100000
        ? 3
        : 2;

  const investorRoi = useMemo(
    () =>
      calculateInvestorRoiModel({
        purchasePriceInr: invPrice,
        downPaymentPercent: invDownPaymentPct,
        loanInterestRatePercent: invRatePct,
        loanTenureYears: invTenureYrs,
        expectedMonthlyRentInr: invMonthlyRent,
        occupancyRatePercent: invOccupancyPct,
        annualMaintenanceAndTaxInr: invAnnualExpenses,
        expectedAnnualAppreciationPercent: invAppreciationPct,
      }),
    [
      invPrice,
      invDownPaymentPct,
      invRatePct,
      invTenureYrs,
      invMonthlyRent,
      invOccupancyPct,
      invAnnualExpenses,
      invAppreciationPct,
    ]
  );

  const comparables = useMemo(
    () => (targetProperty ? findComparablePropertiesForIntelligence(activeProperties, targetProperty) : []),
    [activeProperties, targetProperty]
  );

  const buyerComparables = useMemo(() => {
    if (!targetProperty) return [];
    if (targetTx === 'Buy') return comparables;
    return activeProperties
      .filter((p) => p.id !== targetProperty.id && resolveTransactionType(p) === 'Buy')
      .filter(
        (p) =>
          resolveMarketplaceCategory(p) === targetMktCat || p.category === targetProperty.category
      )
      .sort((a, b) => {
        const aLoc = a.locality.toLowerCase() === targetProperty.locality.toLowerCase() ? 0 : 1;
        const bLoc = b.locality.toLowerCase() === targetProperty.locality.toLowerCase() ? 0 : 1;
        return aLoc - bLoc;
      })
      .slice(0, 4);
  }, [activeProperties, targetProperty, targetTx, targetMktCat, comparables]);

  const rentalComparables = useMemo(() => {
    if (!targetProperty) return [];
    if (targetTx === 'Rent') return comparables;
    return activeProperties
      .filter(
        (p) =>
          p.id !== targetProperty.id &&
          resolveTransactionType(p) === 'Rent' &&
          p.rent > 100
      )
      .filter(
        (p) =>
          resolveMarketplaceCategory(p) === targetMktCat ||
          p.category === targetProperty.category ||
          p.locality.toLowerCase() === targetProperty.locality.toLowerCase()
      )
      .sort((a, b) => {
        const aLoc = a.locality.toLowerCase() === targetProperty.locality.toLowerCase() ? 0 : 1;
        const bLoc = b.locality.toLowerCase() === targetProperty.locality.toLowerCase() ? 0 : 1;
        if (aLoc !== bLoc) return aLoc - bLoc;
        return Math.abs(a.rent - Math.max(targetProperty.rent, 25000)) -
          Math.abs(b.rent - Math.max(targetProperty.rent, 25000));
      })
      .slice(0, 4);
  }, [activeProperties, targetProperty, targetTx, targetMktCat, comparables]);

  const providerSnapshot = useMemo(
    () =>
      buildLocalityIntelligenceSnapshot(
        providerLocality,
        activeProperties,
        marketSummary?.latestBenchmarks
      ),
    [providerLocality, activeProperties, marketSummary?.latestBenchmarks]
  );

  const isResidentialRentalEligible =
    targetProperty &&
    targetTx === 'Rent' &&
    targetProperty.category === 'Residential';

  const providerCompleteness = useMemo((): {
    scorePct: number;
    passedCount: number;
    totalCount: number;
    checks: CompletenessCheckItem[];
  } => {
    if (!targetProperty || !targetEnrichment) {
      return { scorePct: 0, passedCount: 0, totalCount: 0, checks: [] };
    }
    const hasAreaAndSpecs =
      Number(targetProperty.specs?.areaSqFt) > 0 &&
      Boolean(targetProperty.specs?.occupancyOrType?.trim());
    const hasPricing =
      targetTx === 'Buy'
        ? Number(targetProperty.specs?.salePriceInr) > 0
        : targetProperty.rent > 0 && targetEnrichment.deposit.status !== 'not_available';
    const hasMedia =
      Boolean(targetProperty.imageUrl?.trim()) ||
      Boolean(targetProperty.specs?.galleryImages && targetProperty.specs.galleryImages.length > 0) ||
      Boolean(targetProperty.specs?.virtualTour?.scenes?.length);
    const hasAmenitiesAndTransit =
      targetEnrichment.amenities.amenities.length >= 3 &&
      Boolean(targetProperty.transport?.nearestMetroStation || targetProperty.transport?.busStopProximity);
    const hasCoords = targetEnrichment.coordinates.available;
    const hasDescriptionAndReference =
      Boolean(targetProperty.description && targetProperty.description.trim().length >= 30) &&
      (Boolean(targetProperty.sourceDetails?.contactConsent) ||
        Boolean(targetProperty.sourceDetails?.referenceOrReraId) ||
        Boolean(targetProperty.isSample));

    const checks: CompletenessCheckItem[] = [
      {
        label: 'Area & Segment Specs',
        passed: hasAreaAndSpecs,
        detail: hasAreaAndSpecs
          ? `${targetProperty.specs.areaSqFt.toLocaleString('en-IN')} sq.ft · ${targetProperty.specs.occupancyOrType}`
          : 'Missing area (sq.ft) or configuration type',
      },
      {
        label: targetTx === 'Buy' ? 'Asking Price & Valuation Basis' : 'Monthly Rent & Deposit Terms',
        passed: hasPricing,
        detail: hasPricing
          ? `${targetPriceInfo?.formattedFull || ''}${targetTx === 'Rent' ? ` · Deposit: ${targetEnrichment.deposit.displayValue}` : ''}`
          : 'Missing primary rent/sale figure or deposit terms',
      },
      {
        label: 'Photos / 360° Media',
        passed: hasMedia,
        detail: targetEnrichment.image.isIllustrative
          ? 'Representative demo asset attached (real owner photo recommended)'
          : 'Submitted listing media present',
      },
      {
        label: 'Amenities & Transit Context',
        passed: hasAmenitiesAndTransit,
        detail: `${targetEnrichment.amenities.amenities.length} amenities · ${targetProperty.transport?.nearestMetroStation || 'Bus/transit info'}`,
      },
      {
        label: 'Locality Coordinates',
        passed: hasCoords,
        detail: targetEnrichment.coordinates.label,
      },
      {
        label: 'Description & Verification Reference',
        passed: hasDescriptionAndReference,
        detail: targetProperty.sourceDetails?.referenceOrReraId
          ? `Ref/RERA: ${targetProperty.sourceDetails.referenceOrReraId}`
          : targetProperty.isSample
            ? 'Sample catalog metadata complete'
            : targetProperty.sourceDetails?.contactConsent
              ? 'Public contact consent recorded'
              : 'Add RERA/Ref ID or explicit contact consent',
      },
    ];

    const passedCount = checks.filter((c) => c.passed).length;
    const scorePct = Math.round((passedCount / checks.length) * 100);
    return { scorePct, passedCount, totalCount: checks.length, checks };
  }, [targetProperty, targetEnrichment, targetTx, targetPriceInfo]);

  // Renter affordability metrics
  const renterMonthlyRent =
    targetProperty && hasIndicativeRent ? Math.round(targetProperty.rent) : null;
  const renterDepositInr = targetEnrichment?.deposit.amountInr ?? null;
  const renterRecommendedIncomeInr =
    renterMonthlyRent !== null ? Math.round(renterMonthlyRent / 0.3) : null;
  const renterMoveInCashInr =
    renterMonthlyRent !== null
      ? renterMonthlyRent + (renterDepositInr !== null ? renterDepositInr : 0)
      : null;
  const renterAnnualOutlayInr =
    renterMonthlyRent !== null ? renterMonthlyRent * 12 : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Workbench Header + Mode Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#144234]">
              <Calculator className="w-3.5 h-3.5" />
              <span>Decision &amp; Financial Intelligence Workbench</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
              Buyer Guide, Rental Check &amp; Investor ROI Studio
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Transparent EMI, Karnataka acquisition costs, yield scenarios, and strictly scoped rental predictions.
            </p>
          </div>

          <div className="w-full lg:w-96 space-y-1">
            <label htmlFor="workbench-reference-property" className="text-[11px] font-semibold text-slate-600 block">
              Reference Property
            </label>
            <select
              id="workbench-reference-property"
              value={targetProperty?.id || ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full text-xs p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-medium text-slate-800"
            >
              {activeProperties.map((p) => {
                const info = getDisplayPriceInfo(p);
                return (
                  <option key={p.id} value={p.id}>
                    [{info.transactionType}] {p.name} — {p.locality} ({info.formattedPrimary})
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* 4 Mode Tabs */}
        <div
          role="tablist"
          aria-label="Financial Intelligence Workbench Modes"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-100"
        >
          {(
            [
              { id: 'buyer', label: 'Buyer EMI & Stamp Duty', icon: Home },
              { id: 'renter', label: 'Renter Intelligence', icon: KeyRound },
              { id: 'investor', label: 'Investor ROI & Cash Flow', icon: TrendingUp },
              { id: 'provider', label: 'Seller / Provider Guide', icon: Building2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`workbench-tab-${tab.id}`}
                role="tab"
                aria-selected={active}
                aria-controls={`workbench-panel-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  active
                    ? 'bg-[#144234] text-white border-[#144234] shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Compact Selected Property Context Bar */}
        {targetProperty && targetPriceInfo && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-[#144234]/10 text-[#144234] font-bold text-[11px] uppercase">
                {targetTx}
              </span>
              <span className="font-bold text-slate-900 truncate">{targetProperty.name}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">{targetProperty.locality}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">{targetMktCat}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono font-semibold text-[#144234]">
                {targetPriceInfo.formattedFull}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                {targetProperty.verificationStatus}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectProperty(targetProperty)}
              className="text-xs font-semibold text-[#144234] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Inspect Listing</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* BUYER TAB */}
      {activeTab === 'buyer' && (
        <section
          id="workbench-panel-buyer"
          role="tabpanel"
          aria-labelledby="workbench-tab-buyer"
          className="space-y-4"
        >
          {targetProperty && targetTx === 'Rent' && (
            <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#0F2744] shrink-0 mt-0.5" />
              <div>
                <strong>Illustrative Buy Scenario for a Rental Listing:</strong>{' '}
                {targetProperty.name} is currently listed for <strong>Rent</strong> ({targetPriceInfo?.formattedFull}). The Purchase Price field below is prefilled with an illustrative capitalization estimate (260× monthly rent, min ₹45 L) that you can edit to evaluate acquisition costs.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                Buyer Acquisition &amp; Home Loan Inputs
              </h2>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  Purchase Price (INR) —{' '}
                  <span className="font-mono text-[#144234]">{formatInrCompact(buyerPrice)}</span>
                </label>
                <input
                  type="number"
                  min={500000}
                  step={250000}
                  value={buyerPrice}
                  onChange={(e) => setBuyerPrice(Math.max(500000, Number(e.target.value) || 500000))}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Down Pay (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={90}
                    value={buyerDownPaymentPct}
                    onChange={(e) => setBuyerDownPaymentPct(Number(e.target.value) || 20)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Interest (%)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={1}
                    max={20}
                    value={buyerRatePct}
                    onChange={(e) => setBuyerRatePct(Number(e.target.value) || 8.6)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 block">Tenure (Yrs)</label>
                  <input
                    type="number"
                    min={1}
                    max={35}
                    value={buyerTenureYrs}
                    onChange={(e) => setBuyerTenureYrs(Number(e.target.value) || 20)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Valuation Boundary:</strong> The 2022 Residential Rental Random Forest model applies ONLY to monthly residential rents — it does not predict sale or plot market values.
                </span>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <h2 className="text-sm font-bold text-slate-900">
                    Monthly EMI, Karnataka Stamp Duty &amp; Acquisition Breakdown
                  </h2>
                  {targetProperty && (
                    <button
                      type="button"
                      onClick={() => onSelectProperty(targetProperty)}
                      className="text-xs font-semibold text-[#144234] hover:underline flex items-center gap-1"
                    >
                      <span>Inspect Selected Property</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[#144234]/8 border border-[#144234]/20">
                    <div className="text-[11px] text-slate-500">Estimated Monthly EMI</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[#144234] mt-0.5">
                      ₹{buyerEstimate.monthlyEmiInr.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {buyerRatePct}% p.a. · {buyerTenureYrs} yrs
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Purchase Price</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(buyerEstimate.propertyPriceInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {buyerEstimate.pricePerSqFtInr
                        ? `₹${buyerEstimate.pricePerSqFtInr.toLocaleString('en-IN')}/sq.ft`
                        : 'Base asset price'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Down Payment ({buyerDownPaymentPct}%)</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(buyerEstimate.downPaymentInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Loan: {formatInrCompact(buyerEstimate.loanAmountInr)}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Karnataka Stamp Duty</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(buyerEstimate.estimatedStampDutyInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {buyerStampDutyRatePct}% statutory planning tier
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Registration Fee</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(buyerEstimate.estimatedRegistrationInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">1% registration baseline</div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#0F2744]/5 border border-[#0F2744]/20">
                    <div className="text-[11px] text-slate-500">Total Acquisition Cost</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#0F2744] mt-0.5">
                      {formatInrCompact(buyerEstimate.totalAcquisitionCostInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Interest: {formatInrCompact(buyerEstimate.totalInterestPayableInr)}
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">{buyerEstimate.assumptionsNote}</p>
              </div>

              {buyerComparables.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-slate-900">
                    Comparable Bengaluru Buy Listings ({buyerComparables.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {buyerComparables.map((comp) => {
                      const cPrice = getDisplayPriceInfo(comp);
                      return (
                        <button
                          key={comp.id}
                          type="button"
                          onClick={() => onSelectProperty(comp)}
                          className="p-3 rounded-xl border border-slate-200 hover:border-[#144234] text-left transition-colors"
                        >
                          <div className="font-bold text-slate-900 truncate">{comp.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {comp.locality} · {comp.specs.areaSqFt.toLocaleString('en-IN')} sq.ft
                          </div>
                          <div className="font-mono font-semibold text-[#144234] mt-1">
                            {cPrice.formattedPrimary} · {cPrice.pricePerSqFtLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* RENTER TAB */}
      {activeTab === 'renter' && (
        <section
          id="workbench-panel-renter"
          role="tabpanel"
          aria-labelledby="workbench-tab-renter"
          className="space-y-6"
        >
          {targetProperty && targetEnrichment && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Renter Affordability, Deposit &amp; Lease Context
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {targetProperty.name} · {targetProperty.locality} · {targetMktCat} ({targetTx})
                  </p>
                </div>

                {targetEnrichment.deposit.isConfigurable && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Deposit Multiplier:</span>
                    {[2, 3, 5, 6, 10].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDepositMultiplierMonths(m)}
                        className={`px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                          depositMultiplierMonths === m
                            ? 'bg-[#144234] text-white border-[#144234] font-semibold'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {m}×
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {targetTx === 'Buy' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] flex items-start gap-2">
                  <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>For-Sale Listing Selected:</strong> {targetProperty.name} is listed for{' '}
                    <strong>Buy</strong> ({targetPriceInfo?.formattedFull}).{' '}
                    {isPlotOrLand
                      ? 'Plots & Land do not carry monthly rental or security deposit terms.'
                      : 'Monthly rent shown below is an indicative catalog rental benchmark; security deposit is not applicable to sale transactions.'}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#144234]/8 border border-[#144234]/20">
                  <div className="text-[11px] text-slate-500">
                    {targetTx === 'Buy' ? 'Indicative Monthly Rent' : 'Monthly Rent'}
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#144234] mt-0.5">
                    {renterMonthlyRent !== null
                      ? `₹${renterMonthlyRent.toLocaleString('en-IN')}`
                      : 'Not applicable'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {renterMonthlyRent !== null
                      ? targetProperty.specs?.areaSqFt > 0
                        ? `₹${Math.round(renterMonthlyRent / targetProperty.specs.areaSqFt).toLocaleString('en-IN')}/sq.ft/mo`
                        : '/month'
                      : isPlotOrLand
                        ? 'Freehold land plot (sale)'
                        : 'Rent unavailable'}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Security Deposit &amp; Multiplier</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {targetEnrichment.deposit.displayValue}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {targetEnrichment.deposit.multiplierMonths !== null
                      ? `${targetEnrichment.deposit.multiplierMonths}× monthly rent`
                      : targetEnrichment.deposit.label}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Rental Affordability (30% Rule)</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {renterRecommendedIncomeInr !== null
                      ? `₹${renterRecommendedIncomeInr.toLocaleString('en-IN')}/mo`
                      : 'Not applicable'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {renterRecommendedIncomeInr !== null
                      ? 'Recommended min monthly income'
                      : 'Only evaluated on rental units'}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0F2744]/5 border border-[#0F2744]/20">
                  <div className="text-[11px] text-slate-500">Upfront Move-In Outlay</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#0F2744] mt-0.5">
                    {renterMoveInCashInr !== null
                      ? `₹${renterMoveInCashInr.toLocaleString('en-IN')}`
                      : 'Not applicable'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {renterAnnualOutlayInr !== null
                      ? `12-mo rent: ${formatInrCompact(renterAnnualOutlayInr)}`
                      : '1st month rent + deposit'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {rentalComparables.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900">
                Relevant Bengaluru Rental Comparisons ({rentalComparables.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {rentalComparables.map((comp) => {
                  const cPrice = getDisplayPriceInfo(comp);
                  const compEnrich = getPropertyDemoEnrichment(comp);
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => onSelectProperty(comp)}
                      className="p-3 rounded-xl border border-slate-200 hover:border-[#144234] text-left transition-colors space-y-1"
                    >
                      <div className="font-bold text-slate-900 truncate">{comp.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {comp.locality} · {comp.specs.areaSqFt.toLocaleString('en-IN')} sq.ft
                      </div>
                      <div className="font-mono font-semibold text-[#144234]">
                        {cPrice.formattedFull}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Deposit: {compEnrich.deposit.displayValue}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {targetProperty && !isResidentialRentalEligible && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  Random Forest Rent Model Not Applicable to {targetMktCat} ({targetTx})
                </div>
                <p>
                  {targetProperty.name} is classified as <strong>{targetTx} · {targetMktCat}</strong>. The trained Random Forest model predicts only monthly Residential Apartment/House rents based on 2022 Bengaluru rental data, so it does not generate a sale or non-residential valuation for this asset.
                </p>
              </div>
            </div>
          )}

          {targetProperty && isResidentialRentalEligible && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    ML Residential Rental Benchmark: {targetProperty.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {targetProperty.locality} · {targetPriceInfo?.formattedFull}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectProperty(targetProperty)}
                  className="px-3 py-1.5 rounded-lg bg-[#144234] text-white text-xs font-semibold"
                >
                  Open Listing Modal
                </button>
              </div>
              <PropertyMlPredictionPanel property={targetProperty} />
            </div>
          )}

          <InteractiveAiRentPredictor
            modelInfo={mlModelInfo}
            defaultLocality={targetProperty?.locality || 'Koramangala'}
          />
        </section>
      )}

      {/* INVESTOR ROI TAB */}
      {activeTab === 'investor' && (
        <section
          id="workbench-panel-investor"
          role="tabpanel"
          aria-labelledby="workbench-tab-investor"
          className="space-y-4"
        >
          {targetProperty && isPlotOrLand && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                <strong>Land Plot Capital Appreciation Note:</strong> {targetProperty.name} is an undeveloped plot ({formatInrCompact(buyerPrice)}). Vacant land typically yields ₹0 rental income until constructed; adjust Monthly Rent to ₹0 below to model pure capital appreciation, or keep an illustrative post-construction rent assumption.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 text-xs">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                Investor ROI &amp; Cash Flow Assumptions
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Purchase Price (₹)</label>
                  <input
                    type="number"
                    step={250000}
                    value={invPrice}
                    onChange={(e) => setInvPrice(Math.max(500000, Number(e.target.value) || 500000))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Monthly Rent (₹)</label>
                  <input
                    type="number"
                    step={1000}
                    value={invMonthlyRent}
                    onChange={(e) => setInvMonthlyRent(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Down Payment (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={invDownPaymentPct}
                    onChange={(e) => setInvDownPaymentPct(Number(e.target.value) || 25)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Occupancy (%)</label>
                  <input
                    type="number"
                    min={40}
                    max={100}
                    value={invOccupancyPct}
                    onChange={(e) => setInvOccupancyPct(Number(e.target.value) || 92)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Loan Rate (%)</label>
                  <input
                    type="number"
                    step={0.1}
                    value={invRatePct}
                    onChange={(e) => setInvRatePct(Number(e.target.value) || 8.6)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Tenure (Years)</label>
                  <input
                    type="number"
                    min={1}
                    max={35}
                    value={invTenureYrs}
                    onChange={(e) => setInvTenureYrs(Number(e.target.value) || 20)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Annual Maint./Tax (₹)</label>
                  <input
                    type="number"
                    step={2000}
                    value={invAnnualExpenses}
                    onChange={(e) => setInvAnnualExpenses(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Appreciation (%/yr)</label>
                  <input
                    type="number"
                    step={0.5}
                    value={invAppreciationPct}
                    onChange={(e) => setInvAppreciationPct(Number(e.target.value) || 6)}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 pt-1">{investorRoi.disclaimer}</p>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                  Rental Income, Yields &amp; 5-Year Illustrative Cash Flow
                </h2>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Annual Rental Income</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(investorRoi.effectiveAnnualRentInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Gross: {formatInrCompact(investorRoi.grossAnnualRentInr)} ({invOccupancyPct}% occ.)
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Gross / Net Yield</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#144234] mt-0.5">
                      {investorRoi.grossRentalYieldPercent}% / {investorRoi.netRentalYieldPercent}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Before debt service
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Operating Expenses &amp; NOI</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatInrCompact(investorRoi.netOperatingIncomeInr)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Expenses: ₹{invAnnualExpenses.toLocaleString('en-IN')}/yr
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">Monthly Pre-Tax Cash Flow</div>
                    <div
                      className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                        investorRoi.monthlyPreTaxCashFlowInr >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {investorRoi.monthlyPreTaxCashFlowInr >= 0 ? '+' : '-'}₹
                      {Math.abs(investorRoi.monthlyPreTaxCashFlowInr).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      EMI: ₹{investorRoi.monthlyDebtServiceInr.toLocaleString('en-IN')}/mo
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">5-Yr Cumulative Cash Flow</div>
                    <div
                      className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                        investorRoi.fiveYearCumulativeCashFlowInr >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {investorRoi.fiveYearCumulativeCashFlowInr >= 0 ? '+' : '-'}
                      {formatInrCompact(Math.abs(investorRoi.fiveYearCumulativeCashFlowInr))}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Assumes 5%/yr rent escalation
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#144234]/8 border border-[#144234]/20">
                    <div className="text-[11px] text-slate-500">5-Yr Cash-on-Cash ROI</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#144234] mt-0.5">
                      {investorRoi.fiveYearCashOnCashRoiPercent}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      5-Yr Value: {formatInrCompact(investorRoi.fiveYearProjectedPropertyValueInr)}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                        <th className="py-2.5 px-3">Scenario</th>
                        <th className="py-2.5 px-3">Apprec. / Occ.</th>
                        <th className="py-2.5 px-3">Net Yield</th>
                        <th className="py-2.5 px-3">Year 1 Cash Flow</th>
                        <th className="py-2.5 px-3">5-Yr Value</th>
                        <th className="py-2.5 px-3">5-Yr ROI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {investorRoi.scenarios.map((sc) => (
                        <tr key={sc.label}>
                          <td className="py-2.5 px-3 font-sans font-bold text-slate-900">
                            {sc.label}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {sc.appreciationRatePercent}% / {sc.occupancyRatePercent}%
                          </td>
                          <td className="py-2.5 px-3 text-slate-800">{sc.netYieldPercent}%</td>
                          <td
                            className={`py-2.5 px-3 ${
                              sc.year1NetCashFlowInr >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {sc.year1NetCashFlowInr >= 0 ? '+' : ''}
                            {formatInrCompact(sc.year1NetCashFlowInr)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-900 font-semibold">
                            {formatInrCompact(sc.fiveYearProjectedValueInr)}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-[#144234]">
                            {sc.fiveYearTotalRoiPercent}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* PROVIDER ESTIMATOR TAB */}
      {activeTab === 'provider' && (
        <section
          id="workbench-panel-provider"
          role="tabpanel"
          aria-labelledby="workbench-tab-provider"
          className="space-y-6"
        >
          {/* Selected Listing Verification & Completeness Card */}
          {targetProperty && targetSourceInfo && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Selected Listing Verification &amp; Completeness Audit
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {targetProperty.name} · {targetProviderType} · {targetSourceInfo.sourceName}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1.5 ${
                      targetSourceInfo.isVerifiedListing
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-900 border-amber-200'
                    }`}
                  >
                    {targetSourceInfo.isVerifiedListing ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    <span>Verification: {targetProperty.verificationStatus}</span>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 font-mono font-bold text-[#144234]">
                    Completeness: {providerCompleteness.scorePct}% ({providerCompleteness.passedCount}/{providerCompleteness.totalCount})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {providerCompleteness.checks.map((item) => (
                  <div
                    key={item.label}
                    className={`p-3 rounded-xl border ${
                      item.passed
                        ? 'bg-emerald-50/40 border-emerald-200/80'
                        : 'bg-amber-50/50 border-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-slate-900">
                      {item.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#144234] shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      )}
                      <span>{item.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1">{item.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h2 className="text-sm font-bold text-slate-900">
                  Bengaluru Micro-Market Pricing Benchmarks
                </h2>
                <select
                  value={providerLocality}
                  onChange={(e) => setProviderLocality(e.target.value)}
                  className="p-1.5 rounded-lg border border-slate-300 bg-white font-medium"
                >
                  {Array.from(new Set(activeProperties.map((p) => p.locality)))
                    .sort()
                    .map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Catalog Median Rent</div>
                  <div className="text-base font-bold font-mono text-[#144234] mt-0.5">
                    {providerSnapshot.medianRentInr
                      ? `₹${providerSnapshot.medianRentInr.toLocaleString('en-IN')}/mo`
                      : 'Data unavailable'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Catalog Median Buy Price</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                    {providerSnapshot.medianBuyPricePerSqFtInr
                      ? `₹${providerSnapshot.medianBuyPricePerSqFtInr.toLocaleString('en-IN')}/sq.ft`
                      : 'Data unavailable'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">RentWise Snapshot Median</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                    {providerSnapshot.currentMarketMedianInr
                      ? `₹${providerSnapshot.currentMarketMedianInr.toLocaleString('en-IN')}/mo`
                      : 'Data unavailable'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">Active Competing Listings</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                    {providerSnapshot.activeListingsCount}
                  </div>
                </div>
              </div>

              {targetProperty && targetPriceInfo && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-800">
                    Selected Listing Pricing Context ({targetProperty.locality})
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Listed {targetPriceInfo.unitLabel}:{' '}
                    <strong className="font-mono text-[#144234]">
                      {targetPriceInfo.formattedFull}
                    </strong>{' '}
                    ({targetPriceInfo.pricePerSqFtLabel}).{' '}
                    {isResidentialRentalEligible
                      ? 'Supported by the 2022 Residential Rental Random Forest model and RentWise benchmarks (see Renter Intelligence tab).'
                      : `Pricing guidance for ${targetTx} · ${targetMktCat} relies on local catalog comparables; the 2022 Residential Rental ML model does not price non-residential or Buy listings.`}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
              <div className="space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                  Provider Verification Workflow &amp; Readiness Guide
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      step: '1. Submission',
                      text: 'Enter exact area, transaction type (Rent/Buy), and category-matched amenities.',
                    },
                    {
                      step: '2. Moderation',
                      text: 'Admins review submissions in Management → Audit Trail before approval.',
                    },
                    {
                      step: '3. Contact Consent',
                      text: 'Public contact displays only when provider grants explicit consent.',
                    },
                    {
                      step: '4. Live Availability',
                      text: 'Confirm vacancy dates periodically so seekers trust active listings.',
                    },
                  ].map((wf) => (
                    <div
                      key={wf.step}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5"
                    >
                      <div className="font-bold text-[#144234]">{wf.step}</div>
                      <div className="text-[11px] text-slate-600">{wf.text}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="font-bold text-slate-800">Listing Trust &amp; Readiness Checklist</div>
                <ul className="space-y-2">
                  {[
                    'Provide accurate carpet/super-built-up area and Transaction Type (Rent vs Buy)',
                    'Attach owner-submitted photos or 360° panorama URLs cleanly without watermarks',
                    'Include RERA / reference ID and consent-verified contact details for faster moderation',
                    'Confirm live vacancy date regularly so seeker availability badges stay green',
                  ].map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-[#144234] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Shared Provenance, Enrichment & Contact Provider Context (below active tab panel) */}
      <ProvenanceLegend compact />

      {targetProperty && targetEnrichment && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <span className="font-bold text-slate-900">
                Selected Property Enrichment &amp; Deposit Context: {targetProperty.name}
              </span>
              <span className="text-[11px] text-slate-500 ml-2">
                ({targetTx} · {targetMktCat})
              </span>
            </div>
            {targetEnrichment.deposit.isConfigurable && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Deposit Multiplier:</span>
                {[2, 3, 5, 6, 10].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDepositMultiplierMonths(m)}
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                      depositMultiplierMonths === m
                        ? 'bg-[#144234] text-white border-[#144234] font-semibold'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {m}×
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Security Deposit
              </div>
              <div className="font-mono font-bold text-slate-900">
                {targetEnrichment.deposit.displayValue}
              </div>
              <div className={`text-[10px] ${PROVENANCE_STATE_META[targetEnrichment.deposit.provenanceState].textClass}`}>
                {targetEnrichment.deposit.label}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Livability Rubric
              </div>
              <div className="font-mono font-bold text-slate-900">
                {targetEnrichment.community.available && targetEnrichment.community.scoreOutOfTen !== null
                  ? `${targetEnrichment.community.scoreOutOfTen.toFixed(1)}/10`
                  : 'Unavailable'}
              </div>
              <div className={`text-[10px] ${PROVENANCE_STATE_META[targetEnrichment.community.provenanceState].textClass}`}>
                {targetEnrichment.community.label}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                GPS Coordinates
              </div>
              <div className="font-mono font-bold text-slate-900 truncate">
                {targetEnrichment.coordinates.formattedCoords}
              </div>
              <div className={`text-[10px] ${PROVENANCE_STATE_META[targetEnrichment.coordinates.provenanceState].textClass}`}>
                {targetEnrichment.coordinates.label}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Category Amenities
              </div>
              <div className="font-bold text-slate-900">
                {targetEnrichment.amenities.available
                  ? `${targetEnrichment.amenities.amenities.length} items`
                  : 'Unavailable'}
              </div>
              <div className={`text-[10px] ${PROVENANCE_STATE_META[targetEnrichment.amenities.provenanceState].textClass}`}>
                {targetEnrichment.amenities.label}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Listing Photo
              </div>
              <div className="font-bold text-slate-900 truncate">
                {targetEnrichment.image.isIllustrative ? 'Representative Local Asset' : 'Submitted / Real Media'}
              </div>
              <div className={`text-[10px] ${PROVENANCE_STATE_META[targetEnrichment.image.provenanceState].textClass}`}>
                {targetEnrichment.image.label}
              </div>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100">
            <ContactProviderPanel
              property={targetProperty}
              onInspectProperty={onSelectProperty}
            />
          </div>
        </div>
      )}
    </div>
  );
};
