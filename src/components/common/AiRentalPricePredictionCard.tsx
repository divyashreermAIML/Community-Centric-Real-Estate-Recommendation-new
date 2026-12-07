import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Cpu,
  Info,
  TrendingDown,
  TrendingUp,
  Minus,
} from 'lucide-react';
import type { Property } from '../../types/property';
import type { RentPredictionResult } from '../../utils/mlRentModel';
import type {
  CurrentMarketFreshness,
  PropertyCurrentMarketBenchmark,
} from '../../utils/currentMarketBenchmark';
import { extractPropertyBhk } from '../../utils/recommendationEngine';
import { BENGALURU_LOCALITIES } from '../../data/initialProperties';
import { predictRentViaApi, type MlModelInfoResponse } from '../../utils/storage';

type MarketFreshnessLike = Pick<CurrentMarketFreshness, 'status'>;

function resolveMarketFreshnessStatus(
  benchmark: PropertyCurrentMarketBenchmark | null | undefined,
  marketFreshness?: MarketFreshnessLike | null
): CurrentMarketFreshness['status'] {
  if (marketFreshness?.status) {
    return marketFreshness.status;
  }
  if (!benchmark) {
    return 'unavailable';
  }
  if (benchmark.isStaleSnapshot || Boolean(benchmark.staleNotice)) {
    return 'stale_snapshot';
  }
  return 'current';
}

interface PropertyPredictionCardProps {
  property: Property;
  initialPrediction?: RentPredictionResult | null;
  marketFreshness?: MarketFreshnessLike | null;
}

export const PropertyMlPredictionPanel: React.FC<PropertyPredictionCardProps> = ({
  property,
  initialPrediction = null,
  marketFreshness = null,
}) => {
  const [prediction, setPrediction] = useState<RentPredictionResult | null>(initialPrediction);
  const [isLoading, setIsLoading] = useState<boolean>(!initialPrediction);
  const [error, setError] = useState<string | null>(null);
  const [showModelComparison, setShowModelComparison] = useState(false);

  useEffect(() => {
    if (initialPrediction) {
      setPrediction(initialPrediction);
      setIsLoading(false);
      setError(null);
      return;
    }

    let active = true;
    setIsLoading(true);
    setError(null);

    const hist = property.specs?.historicalDataset;
    const extractedBhk = extractPropertyBhk(property);
    const estimatedBathrooms =
      hist?.bathrooms ||
      (extractedBhk !== null
        ? Math.max(1, Math.min(extractedBhk, extractedBhk >= 3 ? 3 : extractedBhk))
        : undefined);

    predictRentViaApi({
      bhk: extractedBhk ?? 1,
      sizeSqFt:
        Number.isFinite(property.specs?.areaSqFt) && property.specs.areaSqFt > 0
          ? property.specs.areaSqFt
          : undefined,
      bathrooms: estimatedBathrooms,
      floor: hist?.floor,
      areaType: hist?.areaType || 'Super Area',
      furnishingStatus: hist?.furnishingStatus || property.specs?.furnishing,
      locality: property.locality,
      tenantPreferred: hist?.tenantPreferred,
      pointOfContact: hist?.pointOfContact,
      actualRent: Number.isFinite(property.rent) && property.rent > 0 ? property.rent : undefined,
      category: property.category,
    })
      .then((res) => {
        if (!active) return;
        setPrediction(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'Unable to compute ML rental estimate.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [property.id, initialPrediction]);

  return (
    <div className="rounded-xl border border-[#0F2744]/20 bg-slate-50/80 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#0F2744] text-white flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">AI Rental Price Prediction</h4>
            <p className="text-[11px] text-slate-500">
              {prediction?.modelName || 'Random Forest Regressor'} · Trained on 879 Bengaluru records (2022)
            </p>
          </div>
        </div>

        {prediction && (
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
              prediction.valuationStatus === 'below_estimate'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : prediction.valuationStatus === 'above_estimate'
                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                  : 'bg-slate-100 text-slate-800 border-slate-200'
            }`}
          >
            {prediction.valuationStatus === 'below_estimate' ? (
              <TrendingDown className="w-3 h-3" />
            ) : prediction.valuationStatus === 'above_estimate' ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <Minus className="w-3 h-3" />
            )}
            <span>{prediction.valuationLabel}</span>
          </span>
        )}
      </div>

      {isLoading && (
        <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-500">
          Computing Random Forest rental valuation and tree-ensemble uncertainty spread...
        </div>
      )}

      {error && !isLoading && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {prediction && !isLoading && (
        <>
          {prediction.domainApplicability === 'non_residential_reference' && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
              <span>{prediction.domainNote}</span>
            </div>
          )}

          {/* Core Numerical Comparison Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                ML Estimated Rent
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0F2744] mt-0.5">
                ₹{prediction.predictedRent.toLocaleString('en-IN')}
                <span className="text-[11px] font-normal text-slate-500">/mo</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {prediction.localityMatchLabel}
              </div>
            </div>

            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Actual Listed Rent
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#144234] mt-0.5">
                {prediction.actualRent !== null
                  ? `₹${prediction.actualRent.toLocaleString('en-IN')}`
                  : 'N/A'}
                <span className="text-[11px] font-normal text-slate-500">/mo</span>
              </div>
              {prediction.differenceAmount !== null && prediction.differencePercent !== null && (
                <div className="text-[10px] font-mono text-slate-600 mt-0.5">
                  Diff: {prediction.differenceAmount >= 0 ? '+' : '-'}₹
                  {Math.abs(prediction.differenceAmount).toLocaleString('en-IN')} (
                  {prediction.differencePercent >= 0 ? '+' : ''}
                  {prediction.differencePercent}%)
                </div>
              )}
            </div>

            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Prediction Spread (P10–P90)
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{prediction.predictionInterval.low.toLocaleString('en-IN')} – ₹
                {prediction.predictionInterval.high.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Across {prediction.datasetInfo.trainCount} train / {prediction.datasetInfo.testCount} test split
              </div>
            </div>
          </div>

          {/* Market Snapshot Benchmark vs 2022 ML Historical Estimate */}
          {prediction.currentMarketBenchmark ? (() => {
            const benchmark = prediction.currentMarketBenchmark;
            const freshnessStatus = resolveMarketFreshnessStatus(benchmark, marketFreshness);
            const isMarketCurrent = freshnessStatus === 'current';
            const fallbackStaleNotice = !isMarketCurrent
              ? `Latest available snapshot from ${benchmark.asOfDate}${
                  benchmark.daysSinceSnapshot !== null
                    ? ` (${benchmark.daysSinceSnapshot} days old)`
                    : ''
                } is stale and does not represent live current market prices.`
              : null;
            const effectiveStaleNotice = benchmark.staleNotice || fallbackStaleNotice;

            return (
              <div
                className={`p-3 rounded-lg border space-y-1.5 ${
                  isMarketCurrent
                    ? 'bg-emerald-50/50 border-emerald-200/80'
                    : 'bg-amber-50/50 border-amber-200/90'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-[#144234]">
                    {isMarketCurrent
                      ? `Current Market Benchmark (${benchmark.locality} ${benchmark.bhkLabel} · ${benchmark.sourceName})`
                      : `Latest Available Market Snapshot (${benchmark.locality} ${benchmark.bhkLabel} · ${benchmark.sourceName})`}
                  </div>
                  <span className="text-[10px] font-mono text-slate-700">
                    Snapshot Date: {benchmark.asOfDate}
                    {!isMarketCurrent ? ' (Stale)' : ''} · n={benchmark.listingsCount} listings
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      {isMarketCurrent ? 'Current Median Rent' : 'Snapshot Median'}
                    </span>
                    <strong className="font-mono tabular-nums text-[#144234]">
                      ₹{benchmark.medianRentInr.toLocaleString('en-IN')}/mo
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      {isMarketCurrent ? 'Current P25–P75 Range' : 'Snapshot P25–P75 Range'}
                    </span>
                    <strong className="font-mono tabular-nums text-slate-800">
                      ₹{benchmark.p25RentInr.toLocaleString('en-IN')} – ₹
                      {benchmark.p75RentInr.toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      {isMarketCurrent
                        ? '2022 ML vs. Current Market'
                        : '2022 ML vs. Market Snapshot'}
                    </span>
                    {benchmark.mlEstimateVsCurrentDiffInr !== null &&
                    benchmark.mlEstimateVsCurrentDiffPercent !== null ? (
                      <strong className="font-mono tabular-nums text-[#0F2744]">
                        {benchmark.mlEstimateVsCurrentDiffInr >= 0 ? '+' : '-'}₹
                        {Math.abs(benchmark.mlEstimateVsCurrentDiffInr).toLocaleString('en-IN')}{' '}
                        (
                        {benchmark.mlEstimateVsCurrentDiffPercent >= 0 ? '+' : ''}
                        {benchmark.mlEstimateVsCurrentDiffPercent}%)
                      </strong>
                    ) : (
                      <strong className="text-slate-600">—</strong>
                    )}
                  </div>
                </div>
                <div className="text-[10px] text-slate-600">
                  {benchmark.askingVsCurrentLabel}
                </div>
                {effectiveStaleNotice && (
                  <div className="text-[10px] text-amber-900 font-medium">
                    Stale Snapshot Notice: {effectiveStaleNotice}
                  </div>
                )}
              </div>
            );
          })() : (
            <div className="bg-white p-2.5 rounded-lg border border-slate-200 text-[11px] text-slate-500">
              {prediction.domainApplicability === 'direct_residential'
                ? `RentWise aggregate market benchmarks cover 13 core Bengaluru localities (1RK–4BHK); no matching cell is available for "${property.locality}".`
                : `RentWise aggregate market benchmarks apply to residential 1RK–4BHK flats and are not applied to ${property.category} listings.`}
            </div>
          )}

          {/* Per-Property Feature Drivers */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
            <div className="text-[11px] font-bold text-slate-800">
              Key Features Driving This Estimate
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {prediction.topFeatureContributions.slice(0, 4).map((contrib) => (
                <div
                  key={contrib.featureGroup}
                  className="p-2 rounded bg-slate-50 border border-slate-200/80 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                    <span>{contrib.featureGroup}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        contrib.direction === 'increases'
                          ? 'text-[#0F2744]'
                          : contrib.direction === 'decreases'
                            ? 'text-[#144234]'
                            : 'text-slate-500'
                      }`}
                    >
                      {contrib.impactInr >= 0 ? '+' : '-'}₹
                      {Math.abs(contrib.impactInr).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Input: <span className="font-medium">{contrib.displayValue}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Model Evaluation Metrics Strip + Benchmark Toggle */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[#0F2744]" />
                <span>Held-Out Test Metrics ({prediction.datasetInfo.testCount} properties):</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-700">
                <span>
                  R² = <strong>{prediction.modelMetrics.r2Score}</strong>
                </span>
                <span>
                  MAE = <strong>₹{prediction.modelMetrics.maeInr.toLocaleString('en-IN')}</strong>
                </span>
                <span>
                  MedAE = <strong>₹{prediction.modelMetrics.medianAeInr.toLocaleString('en-IN')}</strong>
                </span>
                <span>
                  RMSE = <strong>₹{prediction.modelMetrics.rmseInr.toLocaleString('en-IN')}</strong>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowModelComparison((v) => !v)}
              className="text-[11px] font-semibold text-[#0F2744] hover:underline flex items-center gap-1"
            >
              <span>
                {showModelComparison
                  ? 'Hide Model Benchmark Comparison'
                  : 'Compare Linear Regression vs. Random Forest vs. Gradient Boosting'}
              </span>
              {showModelComparison ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showModelComparison && (
              <div className="overflow-x-auto pt-1">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-2 font-semibold">Model</th>
                      <th className="py-1.5 px-2 font-semibold">MAE</th>
                      <th className="py-1.5 px-2 font-semibold">MedAE</th>
                      <th className="py-1.5 px-2 font-semibold">RMSE</th>
                      <th className="py-1.5 pl-2 font-semibold">Test R²</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prediction.modelComparison.map((m) => (
                      <tr
                        key={m.modelId}
                        className={`border-b border-slate-100 ${
                          m.isPrimaryProduction ? 'bg-[#0F2744]/5 font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        <td className="py-1.5 pr-2">
                          {m.modelName}
                          {m.isPrimaryProduction ? ' (Active)' : ''}
                        </td>
                        <td className="py-1.5 px-2 font-mono tabular-nums">
                          ₹{m.maeInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 font-mono tabular-nums">
                          ₹{m.medianAeInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2 font-mono tabular-nums">
                          ₹{m.rmseInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 pl-2 font-mono tabular-nums">{m.r2Score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-600 flex items-start gap-1.5 pt-0.5">
            <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
            <span>{prediction.disclaimer}</span>
          </div>
        </>
      )}
    </div>
  );
};

interface InteractiveMlEstimatorProps {
  modelInfo: MlModelInfoResponse | null;
  defaultLocality?: string;
  initialResult?: RentPredictionResult | null;
  marketFreshness?: MarketFreshnessLike | null;
}

export const InteractiveAiRentPredictor: React.FC<InteractiveMlEstimatorProps> = ({
  modelInfo,
  defaultLocality,
  initialResult = null,
  marketFreshness = null,
}) => {
  const [locality, setLocality] = useState(
    defaultLocality && defaultLocality !== 'All Localities' ? defaultLocality : 'Indiranagar'
  );
  const [bhk, setBhk] = useState(2);
  const [sizeSqFt, setSizeSqFt] = useState(1100);
  const [bathrooms, setBathrooms] = useState(2);
  const [furnishingStatus, setFurnishingStatus] = useState<
    'Furnished' | 'Semi-Furnished' | 'Unfurnished'
  >('Semi-Furnished');
  const [areaType, setAreaType] = useState<'Super Area' | 'Carpet Area'>('Super Area');
  const [floorNumber, setFloorNumber] = useState(2);
  const [totalFloors, setTotalFloors] = useState(4);
  const [actualRentInput, setActualRentInput] = useState<string>('');

  const [result, setResult] = useState<RentPredictionResult | null>(initialResult);
  const [isPredicting, setIsPredicting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPrediction = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsPredicting(true);
    setError(null);
    try {
      const actualNum = actualRentInput.trim() ? Number(actualRentInput) : undefined;
      const prediction = await predictRentViaApi({
        locality,
        bhk,
        sizeSqFt,
        bathrooms,
        furnishingStatus,
        areaType,
        floor: floorNumber,
        totalFloors,
        actualRent:
          actualNum && Number.isFinite(actualNum) && actualNum > 0 ? actualNum : undefined,
        category: 'Residential',
      });
      setResult(prediction);
    } catch (err: any) {
      setError(err?.message || 'Prediction request failed.');
    } finally {
      setIsPredicting(false);
    }
  };

  useEffect(() => {
    runPrediction();
  }, []);

  const localityChoices = BENGALURU_LOCALITIES.filter((l) => l !== 'All Localities');
  const metrics = result?.modelMetrics || modelInfo?.evaluationMetrics.primary;
  const featureImportances =
    result?.globalFeatureImportances || modelInfo?.featureImportances || [];

  return (
    <section
      aria-label="AI Rental Price Prediction"
      className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F2744] text-white flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F2744]">
              Supervised Machine Learning Estimator
            </div>
            <h2 className="text-lg font-bold text-slate-900">AI Rental Price Prediction</h2>
            <p className="text-xs text-slate-500">
              Random Forest Regressor trained on {modelInfo?.datasetMetadata.totalCleanedRows ?? 879}{' '}
              Bengaluru residential records ({modelInfo?.datasetMetadata.dateRange.earliest ?? '2022-04-27'} to{' '}
              {modelInfo?.datasetMetadata.dateRange.latest ?? '2022-07-09'})
            </p>
          </div>
        </div>

        {metrics && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
            <span>
              Test R²: <strong className="text-[#0F2744]">{metrics.r2Score}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              MAE: <strong className="text-[#144234]">₹{metrics.maeInr.toLocaleString('en-IN')}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              RMSE: <strong>₹{metrics.rmseInr.toLocaleString('en-IN')}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Input Controls */}
        <form onSubmit={runPrediction} className="lg:col-span-5 space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">
                Bengaluru Locality
              </label>
              <input
                type="text"
                list="ml-bengaluru-localities"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="e.g. Koramangala, Indiranagar, Whitefield"
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs focus:outline-none focus:ring-1 focus:ring-[#0F2744]"
              />
              <datalist id="ml-bengaluru-localities">
                {localityChoices.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">BHK</label>
              <select
                value={bhk}
                onChange={(e) => setBhk(Number(e.target.value))}
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs"
              >
                {[1, 2, 3, 4].map((val) => (
                  <option key={val} value={val}>
                    {val} BHK
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Bathrooms</label>
              <select
                value={bathrooms}
                onChange={(e) => setBathrooms(Number(e.target.value))}
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs"
              >
                {[1, 2, 3, 4, 5].map((val) => (
                  <option key={val} value={val}>
                    {val}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Area Size (sq.ft)</label>
              <input
                type="number"
                min={120}
                max={15000}
                step={50}
                value={sizeSqFt}
                onChange={(e) => setSizeSqFt(Math.max(120, Number(e.target.value) || 120))}
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs font-mono"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Furnishing Status</label>
              <select
                value={furnishingStatus}
                onChange={(e) => setFurnishingStatus(e.target.value as any)}
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs"
              >
                <option value="Semi-Furnished">Semi-Furnished</option>
                <option value="Furnished">Furnished</option>
                <option value="Unfurnished">Unfurnished</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Area Type</label>
              <select
                value={areaType}
                onChange={(e) => setAreaType(e.target.value as any)}
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs"
              >
                <option value="Super Area">Super Area</option>
                <option value="Carpet Area">Carpet Area</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Floor / Total Floors
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={floorNumber}
                  onChange={(e) => setFloorNumber(Math.max(0, Number(e.target.value) || 0))}
                  aria-label="Unit floor"
                  className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs font-mono"
                />
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={totalFloors}
                  onChange={(e) => setTotalFloors(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="Total building floors"
                  className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">
                Asking Rent to Compare (Optional ₹/mo)
              </label>
              <input
                type="number"
                min={1000}
                max={500000}
                step={500}
                value={actualRentInput}
                onChange={(e) => setActualRentInput(e.target.value)}
                placeholder="Leave blank or enter asking rent to compare"
                className="w-full p-2 rounded-lg bg-white border border-slate-300 text-xs font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isPredicting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0F2744] hover:bg-[#193B66] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            {isPredicting ? 'Predicting Rent...' : 'Predict Rental Price with Random Forest'}
          </button>

          {error && (
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}
        </form>

        {/* Right: Prediction Output, Uncertainty, Importances & Disclaimer */}
        <div className="lg:col-span-7 space-y-4">
          {result ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[#0F2744]/5 border border-[#0F2744]/20">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#0F2744]">
                    Estimated Monthly Rent
                  </div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0F2744] mt-1">
                    ₹{result.predictedRent.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {result.localityMatchLabel}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Prediction Interval (P10–P90)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                    ₹{result.predictionInterval.low.toLocaleString('en-IN')} – ₹
                    {result.predictionInterval.high.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Ensemble tree spread ({modelInfo?.evaluationMetrics.testResidualCoverage.treeIntervalEmpiricalCoveragePercent ?? 71.5}% empirical test coverage)
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {result.actualRent !== null ? 'Actual vs. Estimate' : 'Test MedAE Accuracy'}
                  </div>
                  {result.actualRent !== null ? (
                    <>
                      <div className="text-base font-bold font-mono tabular-nums text-[#144234] mt-1.5">
                        ₹{result.actualRent.toLocaleString('en-IN')}/mo
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        {result.valuationLabel}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-base font-bold font-mono tabular-nums text-[#144234] mt-1.5">
                        ±₹{result.modelMetrics.medianAeInr.toLocaleString('en-IN')}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Median absolute error on held-out test split
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Market Snapshot Benchmark vs 2022 ML Estimate */}
              {result.currentMarketBenchmark ? (() => {
                const benchmark = result.currentMarketBenchmark;
                const freshnessStatus = resolveMarketFreshnessStatus(benchmark, marketFreshness);
                const isMarketCurrent = freshnessStatus === 'current';
                const fallbackStaleNotice = !isMarketCurrent
                  ? `Latest available snapshot from ${benchmark.asOfDate}${
                      benchmark.daysSinceSnapshot !== null
                        ? ` (${benchmark.daysSinceSnapshot} days old)`
                        : ''
                    } is stale and does not represent live current market prices.`
                  : null;
                const effectiveStaleNotice = benchmark.staleNotice || fallbackStaleNotice;

                return (
                  <div
                    className={`p-3.5 rounded-xl border space-y-1.5 ${
                      isMarketCurrent
                        ? 'bg-emerald-50/50 border-emerald-200/80'
                        : 'bg-amber-50/50 border-amber-200/90'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#144234]">
                        {isMarketCurrent
                          ? `Current RentWise Benchmark (${benchmark.locality} ${benchmark.bhkLabel})`
                          : `Latest Available Market Snapshot (${benchmark.locality} ${benchmark.bhkLabel})`}
                      </span>
                      <span className="font-mono text-[11px] text-slate-700">
                        Snapshot Date: {benchmark.asOfDate}
                        {!isMarketCurrent ? ' (Stale)' : ''} · n={benchmark.listingsCount} listings
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isMarketCurrent ? 'Current Median' : 'Snapshot Median'}
                        </span>
                        <strong className="font-mono tabular-nums text-[#144234]">
                          ₹{benchmark.medianRentInr.toLocaleString('en-IN')}/mo
                        </strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isMarketCurrent ? 'Current P25–P75 IQR' : 'Snapshot P25–P75 IQR'}
                        </span>
                        <strong className="font-mono tabular-nums text-slate-800">
                          ₹{benchmark.p25RentInr.toLocaleString('en-IN')} – ₹
                          {benchmark.p75RentInr.toLocaleString('en-IN')}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          Diff vs. 2022 ML Estimate
                        </span>
                        {benchmark.mlEstimateVsCurrentDiffInr !== null &&
                        benchmark.mlEstimateVsCurrentDiffPercent !== null ? (
                          <strong className="font-mono tabular-nums text-[#0F2744]">
                            {benchmark.mlEstimateVsCurrentDiffInr >= 0 ? '+' : '-'}₹
                            {Math.abs(benchmark.mlEstimateVsCurrentDiffInr).toLocaleString('en-IN')}{' '}
                            (
                            {benchmark.mlEstimateVsCurrentDiffPercent >= 0 ? '+' : ''}
                            {benchmark.mlEstimateVsCurrentDiffPercent}%)
                          </strong>
                        ) : (
                          <strong>—</strong>
                        )}
                      </div>
                    </div>
                    {effectiveStaleNotice && (
                      <div className="text-[10px] text-amber-900 font-medium">
                        Stale Snapshot Notice: {effectiveStaleNotice}
                      </div>
                    )}
                  </div>
                );
              })() : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                  No RentWise market snapshot matches {locality} {bhk} BHK (covered areas:
                  Bellandur, Brookefield, Electronic City, HSR Layout, Halasuru, Hebbal,
                  Indiranagar, Jeevika Hospital, Koramangala, Marathahalli, RT Nagar, Sultan
                  Palya, Whitefield).
                </div>
              )}

              {/* Feature Drivers + Global Permutation Importances */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-800">
                    Local Prediction Explanation
                  </div>
                  <div className="space-y-1.5">
                    {result.topFeatureContributions.slice(0, 4).map((c) => (
                      <div
                        key={c.featureGroup}
                        className="flex items-center justify-between text-[11px] py-1 border-b border-slate-100 last:border-0"
                      >
                        <div>
                          <div className="font-medium text-slate-800">{c.featureGroup}</div>
                          <div className="text-[10px] text-slate-500">{c.displayValue}</div>
                        </div>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            c.direction === 'increases'
                              ? 'text-[#0F2744]'
                              : c.direction === 'decreases'
                                ? 'text-[#144234]'
                                : 'text-slate-500'
                          }`}
                        >
                          {c.impactInr >= 0 ? '+' : '-'}₹
                          {Math.abs(c.impactInr).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-800">
                    Global Feature Importance (Test Set Permutation)
                  </div>
                  <div className="space-y-2">
                    {featureImportances.slice(0, 5).map((imp) => (
                      <div key={imp.featureKey} className="space-y-0.5">
                        <div className="flex justify-between text-[11px] text-slate-700">
                          <span className="truncate pr-2">{imp.label}</span>
                          <span className="font-mono tabular-nums font-semibold">
                            {imp.importancePercent}%
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-[#0F2744] h-full rounded-full"
                            style={{ width: `${Math.min(100, imp.importancePercent)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="p-4 rounded-xl border border-slate-200 text-xs text-slate-500">
              Loading trained Random Forest rental price model...
            </div>
          )}

          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              {result?.disclaimer ||
                modelInfo?.disclaimer ||
                'ML estimates are trained on historical April–July 2022 Bengaluru rental listings (879 records) and do not guarantee current real-world market prices.'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
