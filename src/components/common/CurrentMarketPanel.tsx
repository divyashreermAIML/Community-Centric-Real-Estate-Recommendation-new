import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  ExternalLink,
  Info,
  Layers,
  MapPin,
} from 'lucide-react';
import type { CurrentMarketSummaryResponse } from '../../utils/currentMarketBenchmark';
import { fetchCurrentMarketFromApi } from '../../utils/storage';

interface CurrentMarketPanelProps {
  initialSummary?: CurrentMarketSummaryResponse | null;
  defaultLocality?: string;
}

export const CurrentMarketPanel: React.FC<CurrentMarketPanelProps> = ({
  initialSummary = null,
  defaultLocality = 'All Localities',
}) => {
  const [summary, setSummary] = useState<CurrentMarketSummaryResponse | null>(initialSummary);
  const [isLoading, setIsLoading] = useState<boolean>(!initialSummary);
  const [error, setError] = useState<string | null>(null);
  const [selectedLocality, setSelectedLocality] = useState<string>('All Localities');
  const [selectedBhk, setSelectedBhk] = useState<string>('All');

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
      setIsLoading(false);
      setError(null);
      return;
    }

    let active = true;
    setIsLoading(true);
    setError(null);
    fetchCurrentMarketFromApi()
      .then((res) => {
        if (!active) return;
        setSummary(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'Current rental market benchmarks are currently unavailable.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialSummary]);

  useEffect(() => {
    if (!summary || !defaultLocality || defaultLocality === 'All Localities') {
      setSelectedLocality('All Localities');
      return;
    }
    const match = summary.validationStats.coveredLocalities.find(
      (loc) =>
        loc.toLowerCase() === defaultLocality.toLowerCase() ||
        defaultLocality.toLowerCase().includes(loc.toLowerCase()) ||
        loc.toLowerCase().includes(defaultLocality.toLowerCase())
    );
    setSelectedLocality(match || 'All Localities');
  }, [defaultLocality, summary]);

  const filteredBenchmarks = useMemo(() => {
    if (!summary) return [];
    return summary.latestBenchmarks.filter((item) => {
      if (selectedLocality !== 'All Localities' && item.locality !== selectedLocality) {
        return false;
      }
      if (selectedBhk !== 'All' && item.bhkLabel !== selectedBhk) {
        return false;
      }
      return true;
    });
  }, [summary, selectedLocality, selectedBhk]);

  const aggregateStats = useMemo(() => {
    if (!filteredBenchmarks.length) {
      return {
        totalListings: 0,
        medianShiftPct: null as number | null,
        localityMatchedBaselines: 0,
      };
    }
    const totalListings = filteredBenchmarks.reduce((acc, b) => acc + b.listingsCount, 0);
    const shifts: number[] = [];
    for (const b of filteredBenchmarks) {
      const base = b.historical2022Baseline;
      if (base?.medianRentInr && base.medianRentInr > 0 && base.scope === 'locality_and_bhk') {
        shifts.push(((b.medianRentInr - base.medianRentInr) / base.medianRentInr) * 100);
      }
    }
    shifts.sort((a, b) => a - b);
    const medianShiftPct =
      shifts.length > 0 ? Number(shifts[Math.floor(shifts.length / 2)].toFixed(1)) : null;

    return {
      totalListings,
      medianShiftPct,
      localityMatchedBaselines: shifts.length,
    };
  }, [filteredBenchmarks]);

  const isCurrent = summary?.freshness.status === 'current';

  return (
    <section
      aria-label={isCurrent ? 'Current Bengaluru Rental Market' : 'Latest Available Market Snapshot'}
      className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#144234] text-white flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#144234]">
              {isCurrent
                ? 'Source-Attributed Current Rental Benchmarks'
                : 'Aggregate Rental Market Snapshot (Stale — Not Live)'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {isCurrent ? 'Current Bengaluru Rental Market' : 'Latest Available Market Snapshot'}
              </h2>
              {summary && !isCurrent && summary.freshness.latestAsOfDate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-950 border border-amber-300 font-mono">
                  Stale Snapshot · As of {summary.freshness.latestAsOfDate}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Bengaluru aggregate asking-rent distributions (median, P25–P75 &amp; listing counts) kept strictly
              separate from 2022 ML training records and sample properties.
            </p>
          </div>
        </div>

        {summary && (
          <a
            href={summary.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2744] bg-slate-50 hover:bg-slate-100 px-3 py-2 rounded-xl border border-slate-200 transition-colors shrink-0"
          >
            <span>{summary.sourceName}</span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-[11px]">{summary.sourceLicense}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {isLoading && (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
          Loading aggregate Bengaluru rental market benchmarks...
        </div>
      )}

      {error && !isLoading && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Market Snapshot Unavailable</div>
            <p className="mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {summary && !isLoading && (
        <>
          {/* Honest Freshness / Snapshot Status Warning */}
          {summary.freshness.status !== 'current' && (
            <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold flex flex-wrap items-center gap-2">
                  <span>
                    {summary.freshness.status === 'unavailable'
                      ? 'Market Snapshot Unavailable'
                      : summary.freshness.liveIndexRowsCount === 0
                        ? 'Stale Snapshot Notice — Live Index Paused or Unavailable'
                        : 'Stale Snapshot Notice — Snapshot Over 14 Days Old'}
                  </span>
                  {summary.freshness.latestAsOfDate && (
                    <span className="font-mono text-[11px] bg-white/80 px-2 py-0.5 rounded border border-amber-200">
                      Snapshot Date: {summary.freshness.latestAsOfDate}
                      {summary.freshness.daysSinceLatestSnapshot !== null
                        ? ` (${summary.freshness.daysSinceLatestSnapshot}d old — Stale)`
                        : ' (Stale)'}
                    </span>
                  )}
                </div>
                <p className="leading-relaxed text-amber-900">
                  {summary.freshness.liveIndexRowsCount === 0
                    ? `The live rental index is currently paused or unavailable (0 active live-index rows). Showing the latest recorded daily market snapshot (${summary.freshness.earliestAsOfDate || 'N/A'} to ${summary.freshness.latestAsOfDate || 'N/A'}), which is stale and reflects historical snapshot statistics rather than live current market prices or unit availability.`
                    : `The latest available market snapshot (${summary.freshness.latestAsOfDate || 'N/A'}) is ${summary.freshness.daysSinceLatestSnapshot ?? 'over 14'} days old and is therefore stale. Figures represent aggregate asking-rent statistics, not live individual unit availability.`}
                </p>
              </div>
            </div>
          )}

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#144234]" />
                <span>Covered Localities & Cells</span>
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-[#0F2744]">
                {summary.validationStats.coveredLocalitiesCount}{' '}
                <span className="text-xs font-sans font-semibold text-slate-500">
                  areas · {filteredBenchmarks.length} markets
                </span>
              </div>
              <div className="text-[10px] text-slate-500">
                Configs: {summary.validationStats.coveredBhkConfigs.join(', ')}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-[#144234]" />
                <span>Sampled Listings in View</span>
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-[#144234]">
                {aggregateStats.totalListings.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-slate-500">
                Aggregate market stats only (no live unit booking)
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#0F2744]" />
                <span>{isCurrent ? 'Snapshot Window' : 'Recorded Snapshot Window (Stale)'}</span>
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                {summary.freshness.earliestAsOfDate || 'N/A'} →{' '}
                {summary.freshness.latestAsOfDate || 'N/A'}
              </div>
              <div className="text-[10px] text-slate-500">
                {summary.validationStats.validSnapshotRows} valid daily snapshots (
                {summary.validationStats.duplicatesRemoved} dupes removed)
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0F2744]/5 border border-[#0F2744]/20 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0F2744] flex items-center gap-1">
                <Layers className="w-3 h-3" />
                <span>{isCurrent ? '2022 → Current Market Shift' : '2022 → Snapshot Shift'}</span>
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-[#0F2744]">
                {aggregateStats.medianShiftPct !== null
                  ? `${aggregateStats.medianShiftPct >= 0 ? '+' : ''}${aggregateStats.medianShiftPct}%`
                  : 'N/A'}
              </div>
              <div className="text-[10px] text-slate-600">
                Median change across {aggregateStats.localityMatchedBaselines} 2022 locality-BHK
                pairs
              </div>
            </div>
          </div>

          {/* Clear Distinction Box: Aggregate Market Snapshot vs 2022 Historical ML */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-1">
              <div className="font-bold text-[#144234]">
                {isCurrent
                  ? 'Current Market Data (RentWise Aggregate Benchmarks)'
                  : 'Latest Available Market Snapshot (RentWise Aggregate Benchmarks)'}
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">
                Displays median, 25th–75th percentile (P25–P75), and{' '}
                {isCurrent ? 'active listing counts' : 'sampled listing counts'} per
                locality and BHK from RentWise snapshots ({summary.freshness.earliestAsOfDate} to{' '}
                {summary.freshness.latestAsOfDate}). These are aggregate statistics, not individual
                available flats.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#0F2744]">
                2022 Historical ML Model & Insights (879 Records)
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">
                The Random Forest model remains trained on the cleaned April–July 2022 Bengaluru
                dataset (879 records) so its R²/MAE test evaluation stays uncompromised.{' '}
                {isCurrent ? 'Current RentWise medians' : 'Latest RentWise snapshot medians'} are
                paired transparently alongside 2022 ML estimates.
              </p>
            </div>
          </div>

          {/* Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <span>Locality:</span>
                <select
                  value={selectedLocality}
                  onChange={(e) => setSelectedLocality(e.target.value)}
                  aria-label="Filter current market benchmarks by locality"
                  className="p-2 rounded-lg bg-slate-50 border border-slate-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                >
                  <option value="All Localities">All 13 Covered Localities</option>
                  {summary.validationStats.coveredLocalities.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </label>

              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <span>Configuration:</span>
                <select
                  value={selectedBhk}
                  onChange={(e) => setSelectedBhk(e.target.value)}
                  aria-label="Filter current market benchmarks by BHK"
                  className="p-2 rounded-lg bg-slate-50 border border-slate-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                >
                  <option value="All">All BHK Configs</option>
                  {summary.validationStats.coveredBhkConfigs.map((cfg) => (
                    <option key={cfg} value={cfg}>
                      {cfg}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="text-[11px] font-mono text-slate-500">
              Showing {filteredBenchmarks.length} of {summary.latestBenchmarks.length} latest
              locality-BHK markets
            </div>
          </div>

          {/* Current Market Table */}
          {filteredBenchmarks.length === 0 ? (
            <div className="p-6 text-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
              No RentWise market benchmark rows match {selectedLocality} ({selectedBhk}). Try
              selecting &quot;All BHK Configs&quot; or &quot;All 13 Covered Localities&quot;.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Locality</th>
                    <th className="py-2.5 px-3">Config</th>
                    <th className="py-2.5 px-3">{isCurrent ? 'Current Median' : 'Snapshot Median'}</th>
                    <th className="py-2.5 px-3">P25–P75 Range</th>
                    <th className="py-2.5 px-3">Listings</th>
                    <th className="py-2.5 px-3">As-Of Date</th>
                    <th className="py-2.5 px-3">2022 Historical Baseline</th>
                    <th className="py-2.5 px-3">{isCurrent ? '2022 → Current' : '2022 → Snapshot'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBenchmarks.map((row) => {
                    const base = row.historical2022Baseline;
                    const diffInr =
                      base?.medianRentInr && base.medianRentInr > 0
                        ? row.medianRentInr - base.medianRentInr
                        : null;
                    const diffPct =
                      diffInr !== null && base?.medianRentInr
                        ? Number(((diffInr / base.medianRentInr) * 100).toFixed(1))
                        : null;

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {row.locality}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2744]">
                          {row.bhkLabel}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-[#144234]">
                          ₹{row.medianRentInr.toLocaleString('en-IN')}/mo
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                          ₹{row.p25RentInr.toLocaleString('en-IN')} – ₹
                          {row.p75RentInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                          {row.listingsCount}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                          {row.asOfDate}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {base?.medianRentInr ? (
                            <div>
                              <span className="font-mono tabular-nums font-semibold text-slate-800">
                                ₹{base.medianRentInr.toLocaleString('en-IN')}
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                {base.scope === 'locality_and_bhk'
                                  ? `Locality 2022 (n=${base.sampleCount})`
                                  : `Citywide 2022 (n=${base.sampleCount})`}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">N/A</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          {diffInr !== null && diffPct !== null ? (
                            <span
                              className={`font-semibold ${
                                diffInr >= 0 ? 'text-[#0F2744]' : 'text-[#144234]'
                              }`}
                            >
                              {diffInr >= 0 ? '+' : '-'}₹
                              {Math.abs(diffInr).toLocaleString('en-IN')} (
                              {diffPct >= 0 ? '+' : ''}
                              {diffPct}%)
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Attribution & Disclaimer Footer */}
          <div className="text-[11px] text-slate-600 flex items-start gap-2 pt-1">
            <Info className="w-3.5 h-3.5 text-[#0F2744] shrink-0 mt-0.5" />
            <span>
              {summary.attributionCredit} ({summary.sourceLicense}). {summary.disclaimer}
            </span>
          </div>
        </>
      )}
    </section>
  );
};
