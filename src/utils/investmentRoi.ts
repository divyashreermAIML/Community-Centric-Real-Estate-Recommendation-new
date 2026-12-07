/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Property } from '../types/property.ts';
import { getDisplayPriceInfo, resolveMarketplaceCategory, resolveTransactionType } from './marketplaceHelpers.ts';

export interface BuyerCostEstimateInput {
  propertyPriceInr: number;
  downPaymentPercent: number;
  annualInterestRatePercent: number;
  tenureYears: number;
  areaSqFt?: number;
}

export interface BuyerCostEstimateResult {
  propertyPriceInr: number;
  downPaymentInr: number;
  loanAmountInr: number;
  monthlyEmiInr: number;
  totalInterestPayableInr: number;
  estimatedStampDutyInr: number;
  estimatedRegistrationInr: number;
  totalAcquisitionCostInr: number;
  pricePerSqFtInr: number | null;
  assumptionsNote: string;
}

export interface InvestorRoiInput {
  purchasePriceInr: number;
  downPaymentPercent: number;
  loanInterestRatePercent: number;
  loanTenureYears: number;
  expectedMonthlyRentInr: number;
  occupancyRatePercent: number;
  annualMaintenanceAndTaxInr: number;
  expectedAnnualAppreciationPercent: number;
  annualRentEscalationPercent?: number;
}

export interface InvestorScenarioProjection {
  label: 'Conservative' | 'Base Case' | 'Optimistic';
  appreciationRatePercent: number;
  occupancyRatePercent: number;
  grossYieldPercent: number;
  netYieldPercent: number;
  year1NetCashFlowInr: number;
  fiveYearProjectedValueInr: number;
  fiveYearTotalGainInr: number;
  fiveYearTotalRoiPercent: number;
}

export interface InvestorRoiResult {
  grossAnnualRentInr: number;
  effectiveAnnualRentInr: number;
  grossRentalYieldPercent: number;
  netOperatingIncomeInr: number;
  netRentalYieldPercent: number;
  monthlyDebtServiceInr: number;
  annualDebtServiceInr: number;
  annualPreTaxCashFlowInr: number;
  monthlyPreTaxCashFlowInr: number;
  fiveYearCumulativeCashFlowInr: number;
  fiveYearProjectedPropertyValueInr: number;
  fiveYearCapitalGainInr: number;
  fiveYearTotalNetReturnInr: number;
  fiveYearCashOnCashRoiPercent: number;
  scenarios: InvestorScenarioProjection[];
  disclaimer: string;
}

export function calculateMonthlyEmi(
  principalInr: number,
  annualRatePercent: number,
  tenureYears: number
): number {
  const principal = Math.max(0, Number(principalInr) || 0);
  const months = Math.max(1, Math.round((Number(tenureYears) || 1) * 12));
  const monthlyRate = Math.max(0, Number(annualRatePercent) || 0) / 12 / 100;

  if (principal === 0) return 0;
  if (monthlyRate === 0) return Math.round(principal / months);

  const factor = Math.pow(1 + monthlyRate, months);
  return Math.round((principal * monthlyRate * factor) / (factor - 1));
}

/**
 * Computes illustrative acquisition cost breakdown for Bengaluru / Karnataka buyers.
 * Stamp duty & registration percentages are educational planning baselines only.
 */
export function calculateBuyerFinancialEstimate(
  input: BuyerCostEstimateInput
): BuyerCostEstimateResult {
  const price = Math.max(100000, Math.round(Number(input.propertyPriceInr) || 0));
  const dpPct = Math.min(90, Math.max(10, Number(input.downPaymentPercent) || 20));
  const rate = Math.min(20, Math.max(1, Number(input.annualInterestRatePercent) || 8.6));
  const tenure = Math.min(35, Math.max(1, Number(input.tenureYears) || 20));

  const downPaymentInr = Math.round((price * dpPct) / 100);
  const loanAmountInr = Math.max(0, price - downPaymentInr);
  const monthlyEmiInr = calculateMonthlyEmi(loanAmountInr, rate, tenure);
  const totalInterestPayableInr = Math.max(0, monthlyEmiInr * tenure * 12 - loanAmountInr);

  // Karnataka typical planning baseline (~5% stamp duty above ₹45L, ~1% registration)
  const stampDutyRate = price >= 4500000 ? 0.05 : price >= 2100000 ? 0.03 : 0.02;
  const estimatedStampDutyInr = Math.round(price * stampDutyRate);
  const estimatedRegistrationInr = Math.round(price * 0.01);
  const totalAcquisitionCostInr = price + estimatedStampDutyInr + estimatedRegistrationInr;
  const area = Number(input.areaSqFt || 0);
  const pricePerSqFtInr = area > 0 ? Math.round(price / area) : null;

  return {
    propertyPriceInr: price,
    downPaymentInr,
    loanAmountInr,
    monthlyEmiInr,
    totalInterestPayableInr,
    estimatedStampDutyInr,
    estimatedRegistrationInr,
    totalAcquisitionCostInr,
    pricePerSqFtInr,
    assumptionsNote:
      'Illustrative Karnataka registration planning estimate (5% stamp duty tier + 1% registration; actual statutory charges vary by property valuation & rebates).',
  };
}

function buildScenarioProjection(
  label: InvestorScenarioProjection['label'],
  input: InvestorRoiInput,
  appreciationRatePercent: number,
  occupancyRatePercent: number,
  annualDebtServiceInr: number
): InvestorScenarioProjection {
  const price = Math.max(100000, input.purchasePriceInr);
  const dpPct = Math.min(100, Math.max(10, input.downPaymentPercent));
  const equityInvested = Math.max(1, (price * dpPct) / 100 + price * 0.06);
  const grossAnnualRent = Math.max(0, input.expectedMonthlyRentInr) * 12;
  const effectiveRent = grossAnnualRent * (Math.min(100, Math.max(0, occupancyRatePercent)) / 100);
  const noi = effectiveRent - Math.max(0, input.annualMaintenanceAndTaxInr);
  const grossYieldPercent = Math.round((grossAnnualRent / price) * 1000) / 10;
  const netYieldPercent = Math.round((noi / price) * 1000) / 10;
  const year1NetCashFlowInr = Math.round(noi - annualDebtServiceInr);

  const escalation = (input.annualRentEscalationPercent ?? 5) / 100;
  let cumulativeCashFlow = 0;
  for (let yr = 0; yr < 5; yr++) {
    const yrRent = effectiveRent * Math.pow(1 + escalation, yr);
    const yrNoi = yrRent - Math.max(0, input.annualMaintenanceAndTaxInr) * Math.pow(1.03, yr);
    cumulativeCashFlow += yrNoi - annualDebtServiceInr;
  }

  const fiveYearProjectedValueInr = Math.round(
    price * Math.pow(1 + appreciationRatePercent / 100, 5)
  );
  const capitalGain = fiveYearProjectedValueInr - price;
  const fiveYearTotalGainInr = Math.round(capitalGain + cumulativeCashFlow);
  const fiveYearTotalRoiPercent = Math.round((fiveYearTotalGainInr / equityInvested) * 1000) / 10;

  return {
    label,
    appreciationRatePercent,
    occupancyRatePercent,
    grossYieldPercent,
    netYieldPercent,
    year1NetCashFlowInr,
    fiveYearProjectedValueInr,
    fiveYearTotalGainInr,
    fiveYearTotalRoiPercent,
  };
}

export function calculateInvestorRoiModel(input: InvestorRoiInput): InvestorRoiResult {
  const price = Math.max(100000, Number(input.purchasePriceInr) || 10000000);
  const dpPct = Math.min(100, Math.max(10, Number(input.downPaymentPercent) || 25));
  const rate = Math.min(20, Math.max(0, Number(input.loanInterestRatePercent) || 8.6));
  const tenure = Math.min(35, Math.max(1, Number(input.loanTenureYears) || 20));
  const monthlyRent = Math.max(0, Number(input.expectedMonthlyRentInr) || 0);
  const occupancy = Math.min(100, Math.max(0, Number(input.occupancyRatePercent) || 92));
  const annualExpenses = Math.max(0, Number(input.annualMaintenanceAndTaxInr) || 0);
  const appreciation = Math.min(25, Math.max(-5, Number(input.expectedAnnualAppreciationPercent) || 6));
  const escalation = Math.min(15, Math.max(0, Number(input.annualRentEscalationPercent ?? 5)));

  const downPaymentInr = (price * dpPct) / 100;
  const loanPrincipal = Math.max(0, price - downPaymentInr);
  const monthlyDebtServiceInr = calculateMonthlyEmi(loanPrincipal, rate, tenure);
  const annualDebtServiceInr = monthlyDebtServiceInr * 12;

  const grossAnnualRentInr = Math.round(monthlyRent * 12);
  const effectiveAnnualRentInr = Math.round(grossAnnualRentInr * (occupancy / 100));
  const grossRentalYieldPercent = Math.round((grossAnnualRentInr / price) * 1000) / 10;
  const netOperatingIncomeInr = Math.round(effectiveAnnualRentInr - annualExpenses);
  const netRentalYieldPercent = Math.round((netOperatingIncomeInr / price) * 1000) / 10;
  const annualPreTaxCashFlowInr = Math.round(netOperatingIncomeInr - annualDebtServiceInr);
  const monthlyPreTaxCashFlowInr = Math.round(annualPreTaxCashFlowInr / 12);

  let cumulativeCashFlow = 0;
  for (let yr = 0; yr < 5; yr++) {
    const yrRent = effectiveAnnualRentInr * Math.pow(1 + escalation / 100, yr);
    const yrNoi = yrRent - annualExpenses * Math.pow(1.03, yr);
    cumulativeCashFlow += yrNoi - annualDebtServiceInr;
  }
  const fiveYearCumulativeCashFlowInr = Math.round(cumulativeCashFlow);
  const fiveYearProjectedPropertyValueInr = Math.round(price * Math.pow(1 + appreciation / 100, 5));
  const fiveYearCapitalGainInr = fiveYearProjectedPropertyValueInr - price;
  const fiveYearTotalNetReturnInr = fiveYearCapitalGainInr + fiveYearCumulativeCashFlowInr;
  const equityInvested = Math.max(1, downPaymentInr + price * 0.06);
  const fiveYearCashOnCashRoiPercent =
    Math.round((fiveYearTotalNetReturnInr / equityInvested) * 1000) / 10;

  const normalizedInput: InvestorRoiInput = {
    purchasePriceInr: price,
    downPaymentPercent: dpPct,
    loanInterestRatePercent: rate,
    loanTenureYears: tenure,
    expectedMonthlyRentInr: monthlyRent,
    occupancyRatePercent: occupancy,
    annualMaintenanceAndTaxInr: annualExpenses,
    expectedAnnualAppreciationPercent: appreciation,
    annualRentEscalationPercent: escalation,
  };

  const scenarios: InvestorScenarioProjection[] = [
    buildScenarioProjection(
      'Conservative',
      normalizedInput,
      Math.max(1, Number((appreciation - 2.5).toFixed(1))),
      Math.max(60, occupancy - 8),
      annualDebtServiceInr
    ),
    buildScenarioProjection(
      'Base Case',
      normalizedInput,
      appreciation,
      occupancy,
      annualDebtServiceInr
    ),
    buildScenarioProjection(
      'Optimistic',
      normalizedInput,
      Math.min(18, Number((appreciation + 2.5).toFixed(1))),
      Math.min(98, occupancy + 5),
      annualDebtServiceInr
    ),
  ];

  return {
    grossAnnualRentInr,
    effectiveAnnualRentInr,
    grossRentalYieldPercent,
    netOperatingIncomeInr,
    netRentalYieldPercent,
    monthlyDebtServiceInr,
    annualDebtServiceInr,
    annualPreTaxCashFlowInr,
    monthlyPreTaxCashFlowInr,
    fiveYearCumulativeCashFlowInr,
    fiveYearProjectedPropertyValueInr,
    fiveYearCapitalGainInr,
    fiveYearTotalNetReturnInr,
    fiveYearCashOnCashRoiPercent,
    scenarios,
    disclaimer:
      'Illustrative financial scenario model based strictly on your input assumptions (appreciation, occupancy, interest rate). Not investment advice or a guaranteed price forecast.',
  };
}

export function findComparablePropertiesForIntelligence(
  properties: Property[],
  target: Property
): Property[] {
  const tx = resolveTransactionType(target);
  const mkt = resolveMarketplaceCategory(target);

  return properties
    .filter((p) => p.id !== target.id)
    .filter((p) => resolveTransactionType(p) === tx)
    .filter(
      (p) =>
        resolveMarketplaceCategory(p) === mkt ||
        p.category === target.category
    )
    .sort((a, b) => {
      const aLoc = a.locality.toLowerCase() === target.locality.toLowerCase() ? 0 : 1;
      const bLoc = b.locality.toLowerCase() === target.locality.toLowerCase() ? 0 : 1;
      if (aLoc !== bLoc) return aLoc - bLoc;
      const aAmt = getDisplayPriceInfo(a).amount;
      const bAmt = getDisplayPriceInfo(b).amount;
      const tAmt = getDisplayPriceInfo(target).amount;
      return Math.abs(aAmt - tAmt) - Math.abs(bAmt - tAmt);
    })
    .slice(0, 4);
}
