import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  DoughnutController,
  ArcElement,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import {
  Archive,
  AlertTriangle,
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Filter,
  Home,
  IndianRupee,
  Info,
  MapPin,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  fetchHistoricalInsightsFromApi,
  type HistoricalDatasetMeta,
  type HistoricalRentalRecord,
  type HistoricalInsightsResponse,
} from '../utils/storage';
import {
  buildHistoricalLocalityBreakdown,
  buildHistoricalLocalityOptions,
  computeHistoricalMetrics,
  computeMedian,
  filterHistoricalRecords,
} from '../utils/historicalInsights';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  DoughnutController,
  ArcElement,
  Title,
  Tooltip,
  Legend
);

const DEFAULT_NOTICE =
  'Historical dataset: April–July 2022. These records are for academic analysis and do not represent current property availability or current market prices.';

const DEFAULT_DATASET_META: HistoricalDatasetMeta = {
  datasetTitle: 'House Rent Prediction Dataset (Bengaluru Subset)',
  sourceCsvIdentifier: 'House_Rent_Dataset_347368b0.csv',
  datasetPeriod: 'April–July 2022',
  cleaningPipeline: '4,746 India records → 886 Bengaluru records → 879 cleaned records',
  unavailableFields: [
    'community livability scores',
    'GPS coordinates',
    'amenities',
    'security deposits',
    'property photos',
  ],
  attributionGapNote:
    'Original author, publication date, licence, and external download URL are not available in this repository.',
};

function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return 'Unknown';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const RENT_BUCKETS = [
  { label: '< ₹10k', min: 0, max: 9999 },
  { label: '₹10k – ₹15k', min: 10000, max: 14999 },
  { label: '₹15k – ₹25k', min: 15000, max: 24999 },
  { label: '₹25k – ₹40k', min: 25000, max: 39999 },
  { label: '₹40k – ₹75k', min: 40000, max: 74999 },
  { label: '₹75k+', min: 75000, max: Number.POSITIVE_INFINITY },
] as const;

export interface HistoricalInsightsPageProps {
  initialData?: HistoricalInsightsResponse | null;
  initialError?: string | null;
  initialLocality?: string;
}

export const HistoricalInsightsPage: React.FC<HistoricalInsightsPageProps> = ({
  initialData = null,
  initialError = null,
  initialLocality = 'All Localities',
}) => {
  const [records, setRecords] = useState<HistoricalRentalRecord[]>(
    () => initialData?.records || []
  );
  const [dataSource, setDataSource] = useState<'supabase-postgres' | 'local-csv-fallback' | ''>(
    () => initialData?.source || ''
  );
  const [noticeText, setNoticeText] = useState<string>(
    () => initialData?.notice || DEFAULT_NOTICE
  );
  const [datasetMeta, setDatasetMeta] = useState<HistoricalDatasetMeta>(
    () => initialData?.datasetMeta || DEFAULT_DATASET_META
  );
  const [isLoading, setIsLoading] = useState<boolean>(!initialData && !initialError);
  const [loadError, setLoadError] = useState<string | null>(initialError);

  // Filters
  const [selectedLocality, setSelectedLocality] = useState<string>(initialLocality);
  const [selectedBhk, setSelectedBhk] = useState<string>('All');
  const [selectedFurnishing, setSelectedFurnishing] = useState<string>('All');
  const [minRentInput, setMinRentInput] = useState<string>('');
  const [maxRentInput, setMaxRentInput] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const PAGE_SIZE = 20;

  // Chart refs
  const bhkRentChartRef = useRef<HTMLCanvasElement | null>(null);
  const localityRentChartRef = useRef<HTMLCanvasElement | null>(null);
  const furnishingChartRef = useRef<HTMLCanvasElement | null>(null);
  const rentDistChartRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstances = useRef<Record<string, ChartJS | null>>({});

  useEffect(() => {
    if (initialData) {
      setRecords(initialData.records || []);
      setDataSource(initialData.source);
      if (initialData.notice) setNoticeText(initialData.notice);
      if (initialData.datasetMeta) setDatasetMeta(initialData.datasetMeta);
      setLoadError(null);
      setIsLoading(false);
      return;
    }
    if (initialError) {
      setLoadError(initialError);
      setIsLoading(false);
      return;
    }

    let active = true;
    setIsLoading(true);
    setLoadError(null);

    fetchHistoricalInsightsFromApi()
      .then((res) => {
        if (!active) return;
        setRecords(res.records || []);
        setDataSource(res.source);
        if (res.notice) setNoticeText(res.notice);
        if (res.datasetMeta) setDatasetMeta(res.datasetMeta);
      })
      .catch((err: any) => {
        if (!active) return;
        setLoadError(err?.message || 'Unable to load historical Bengaluru dataset.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialData, initialError]);

  // Derive distinct locality filter options strictly from loaded DB records (case-insensitive)
  const localityOptions = useMemo(() => buildHistoricalLocalityOptions(records), [records]);

  const bhkOptions = useMemo(() => {
    const set = new Set<number>();
    for (const r of records) set.add(r.bhk);
    return Array.from(set).sort((a, b) => a - b);
  }, [records]);

  const datasetRentBounds = useMemo(() => {
    if (records.length === 0) return { min: 0, max: 0 };
    let min = records[0].rent;
    let max = records[0].rent;
    for (const r of records) {
      if (r.rent < min) min = r.rent;
      if (r.rent > max) max = r.rent;
    }
    return { min, max };
  }, [records]);

  // Filtered historical records
  const filteredRecords = useMemo(
    () =>
      filterHistoricalRecords(records, {
        selectedLocality,
        selectedBhk,
        selectedFurnishing,
        minRentInput,
        maxRentInput,
      }),
    [records, selectedLocality, selectedBhk, selectedFurnishing, minRentInput, maxRentInput]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedLocality, selectedBhk, selectedFurnishing, minRentInput, maxRentInput]);

  // Aggregate statistics strictly computed from filtered database records
  const metrics = useMemo(() => computeHistoricalMetrics(filteredRecords), [filteredRecords]);

  // Rent by BHK breakdown
  const bhkBreakdown = useMemo(() => {
    const groups = new Map<number, HistoricalRentalRecord[]>();
    for (const r of filteredRecords) {
      const list = groups.get(r.bhk) || [];
      list.push(r);
      groups.set(r.bhk, list);
    }
    return Array.from(groups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([bhk, list]) => {
        const rents = list.map((x) => x.rent).sort((a, b) => a - b);
        const sizes = list.map((x) => x.sizeSqFt).sort((a, b) => a - b);
        const avgRent = Math.round(rents.reduce((s, v) => s + v, 0) / list.length);
        return {
          bhk,
          label: `${bhk} BHK`,
          count: list.length,
          minRent: rents[0],
          medianRent: computeMedian(rents),
          avgRent,
          maxRent: rents[rents.length - 1],
          medianSize: computeMedian(sizes),
        };
      });
  }, [filteredRecords]);

  // Rent by Locality breakdown (case-insensitive distinct localities, sorted by volume)
  const localityBreakdown = useMemo(
    () => buildHistoricalLocalityBreakdown(filteredRecords),
    [filteredRecords]
  );

  const topLocalities = useMemo(() => localityBreakdown.slice(0, 12), [localityBreakdown]);
  const lowSampleLocalityCount = useMemo(
    () => localityBreakdown.filter((loc) => loc.count < 5).length,
    [localityBreakdown]
  );

  // Furnishing Distribution
  const furnishingBreakdown = useMemo(() => {
    const counts: Record<HistoricalRentalRecord['furnishingStatus'], number> = {
      'Semi-Furnished': 0,
      Unfurnished: 0,
      Furnished: 0,
    };
    for (const r of filteredRecords) {
      counts[r.furnishingStatus] = (counts[r.furnishingStatus] || 0) + 1;
    }
    return counts;
  }, [filteredRecords]);

  // Rent Histogram Buckets
  const rentHistogram = useMemo(() => {
    return RENT_BUCKETS.map((bucket) => ({
      label: bucket.label,
      count: filteredRecords.filter((r) => r.rent >= bucket.min && r.rent <= bucket.max).length,
    }));
  }, [filteredRecords]);

  // Chart.js lifecycle
  useEffect(() => {
    Object.values(chartInstances.current).forEach((c) => c?.destroy());
    chartInstances.current = {};

    if (isLoading || filteredRecords.length === 0) return;

    // 1. Rent by BHK Chart
    if (bhkRentChartRef.current) {
      chartInstances.current.bhkRent = new ChartJS(bhkRentChartRef.current, {
        type: 'bar',
        data: {
          labels: bhkBreakdown.map((b) => `${b.label} (n=${b.count})`),
          datasets: [
            {
              label: 'Median Rent (₹/mo)',
              data: bhkBreakdown.map((b) => b.medianRent),
              backgroundColor: '#144234',
              borderRadius: 6,
            },
            {
              label: 'Average Rent (₹/mo)',
              data: bhkBreakdown.map((b) => b.avgRent),
              backgroundColor: '#10B981',
              borderRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 12, font: { size: 11 } },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ₹${Number(ctx.raw).toLocaleString('en-IN')}`,
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: {
                callback: (val) => `₹${Math.round(Number(val) / 1000)}k`,
                font: { family: "'JetBrains Mono', monospace" },
              },
              grid: { color: '#F1F5F9' },
            },
            x: { grid: { display: false } },
          },
        },
      });
    }

    // 2. Rent by Locality Chart (Top 12)
    if (localityRentChartRef.current) {
      chartInstances.current.localityRent = new ChartJS(localityRentChartRef.current, {
        type: 'bar',
        data: {
          labels: topLocalities.map((l) =>
            `${l.locality.length > 20 ? `${l.locality.slice(0, 20)}...` : l.locality} (${l.count})`
          ),
          datasets: [
            {
              label: 'Median Rent (₹/mo)',
              data: topLocalities.map((l) => l.medianRent),
              backgroundColor: '#144234',
              borderRadius: 4,
            },
            {
              label: 'Average Rent (₹/mo)',
              data: topLocalities.map((l) => l.avgRent),
              backgroundColor: '#34d399',
              borderRadius: 4,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 12, font: { size: 11 } },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ₹${Number(ctx.raw).toLocaleString('en-IN')}`,
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: {
                callback: (val) => `₹${Math.round(Number(val) / 1000)}k`,
                font: { family: "'JetBrains Mono', monospace" },
              },
              grid: { color: '#F1F5F9' },
            },
            y: {
              grid: { display: false },
              ticks: { font: { size: 11 } },
            },
          },
        },
      });
    }

    // 3. Furnishing Distribution Doughnut Chart
    if (furnishingChartRef.current) {
      chartInstances.current.furnishing = new ChartJS(furnishingChartRef.current, {
        type: 'doughnut',
        data: {
          labels: ['Semi-Furnished', 'Unfurnished', 'Furnished'],
          datasets: [
            {
              data: [
                furnishingBreakdown['Semi-Furnished'],
                furnishingBreakdown.Unfurnished,
                furnishingBreakdown.Furnished,
              ],
              backgroundColor: ['#144234', '#64748b', '#059669'],
              borderWidth: 2,
              borderColor: '#ffffff',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '66%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 12, font: { size: 11 } },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const val = Number(ctx.raw || 0);
                  const pct =
                    filteredRecords.length > 0
                      ? ((val / filteredRecords.length) * 100).toFixed(1)
                      : '0.0';
                  return `${ctx.label}: ${val} listings (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }

    // 4. Rent Distribution Histogram
    if (rentDistChartRef.current) {
      chartInstances.current.rentDist = new ChartJS(rentDistChartRef.current, {
        type: 'bar',
        data: {
          labels: rentHistogram.map((b) => b.label),
          datasets: [
            {
              label: 'Historical Listings',
              data: rentHistogram.map((b) => b.count),
              backgroundColor: '#0f766e',
              borderRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.raw} historical listings`,
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: { font: { family: "'JetBrains Mono', monospace" } },
              grid: { color: '#F1F5F9' },
            },
            x: { grid: { display: false } },
          },
        },
      });
    }

    return () => {
      Object.values(chartInstances.current).forEach((c) => c?.destroy());
      chartInstances.current = {};
    };
  }, [
    isLoading,
    filteredRecords.length,
    bhkBreakdown,
    topLocalities,
    furnishingBreakdown,
    rentHistogram,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRecords.slice(start, start + PAGE_SIZE);
  }, [filteredRecords, currentPage]);

  const handleResetFilters = () => {
    setSelectedLocality('All Localities');
    setSelectedBhk('All');
    setSelectedFurnishing('All');
    setMinRentInput('');
    setMaxRentInput('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Archive className="w-6 h-6 text-[#144234]" />
              <span>Historical Bengaluru Rental Insights ({datasetMeta.datasetPeriod})</span>
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-950 border border-amber-300">
              Archival 2022 Data — Not Live Market
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Exploratory academic analysis of imported Bengaluru archival rental records from{' '}
            <strong>{datasetMeta.datasetPeriod}</strong> (<span className="font-mono">HIST-BLR-*</span>),
            isolated from active recommendations, search, comparison, and map listings.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-600 space-y-1 shrink-0 max-w-md">
          <div className="flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-[#144234] shrink-0 mt-0.5" />
            <div>
              <span className="text-slate-500">Dataset Source: </span>
              <strong className="text-slate-900">{datasetMeta.datasetTitle}</strong>
              <div className="text-[11px] text-slate-500 font-mono">
                {datasetMeta.sourceCsvIdentifier} · {datasetMeta.cleaningPipeline}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
            <Database className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              <span className="text-slate-500">Storage Location: </span>
              <strong className="text-slate-900">
                {dataSource === 'supabase-postgres'
                  ? 'Supabase PostgreSQL'
                  : dataSource === 'local-csv-fallback'
                    ? 'Local Cleaned CSV'
                    : 'Loading...'}
              </strong>
            </span>
          </div>
          <p className="text-[10px] text-slate-500 leading-snug pt-0.5">
            Attribution note: {datasetMeta.attributionGapNote}
          </p>
        </div>
      </div>

      {/* Mandatory Academic / Historical Disclaimer Banner (Amber) */}
      <div
        role="note"
        aria-label="Archival dataset academic disclaimer"
        className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-amber-950"
      >
        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-xs sm:text-sm font-semibold">{noticeText}</p>
          <p className="text-[11px] text-amber-800">
            {datasetMeta.datasetPeriod} archival records do not reflect current market prices, live vacancy, or independently verified property details.
          </p>
        </div>
      </div>

      {/* Transparency Guidance: What You Can & Cannot Conclude + Unavailable CSV Fields */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-800">
            What You Can and Cannot Conclude ({datasetMeta.datasetPeriod})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-1.5">
              <div className="font-bold text-[#144234] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>What You Can Conclude</span>
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-700 leading-relaxed">
                <li>Observed Bengaluru asking rents, sizes, BHK mix, and furnishing share during {datasetMeta.datasetPeriod}.</li>
                <li>Historical median/average price shifts across BHK tiers and higher-volume localities.</li>
                <li>The 879-record academic baseline used to train and evaluate the 2022 Random Forest reference model.</li>
              </ul>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1.5">
              <div className="font-bold text-amber-950 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>What You Cannot Conclude</span>
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-950/90 leading-relaxed">
                <li>Current market rents, active rental inventory, or unit availability today.</li>
                <li>Independent verification of landlords, amenities, deposits, or neighborhood livability.</li>
                <li>Representative locality averages where sample size is tiny (fewer than 5 records).</li>
                <li>Active phone/enquiry reachability from CSV &quot;Contact Owner&quot; / &quot;Contact Agent&quot; labels.</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Unavailable CSV Fields — Not Fabricated
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            The following attributes were absent in <span className="font-mono">{datasetMeta.sourceCsvIdentifier}</span> and are intentionally omitted rather than invented or estimated:
          </p>
          <ul className="space-y-1 text-[11px] text-slate-700">
            {datasetMeta.unavailableFields.map((field) => (
              <li key={field} className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
                <span className="capitalize">{field}</span>
                <span className="text-slate-400 ml-auto font-mono text-[10px]">Unavailable</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Filters Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <Filter className="w-4 h-4 text-[#144234]" />
            <span>Historical Dataset Filters</span>
          </div>
          <button
            type="button"
            onClick={handleResetFilters}
            className="text-xs font-semibold text-slate-600 hover:text-[#144234] flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Locality Filter */}
          <div className="space-y-1 lg:col-span-2">
            <label
              className="text-[11px] font-semibold text-slate-500 uppercase block"
              title="Distinct Bengaluru localities grouped case-insensitively across all imported records"
            >
              Locality ({localityOptions.length} distinct localities)
            </label>
            <select
              value={selectedLocality}
              onChange={(e) => setSelectedLocality(e.target.value)}
              className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              <option value="All Localities">All Localities ({records.length})</option>
              {localityOptions.map(([loc, count]) => (
                <option key={loc} value={loc}>
                  {loc} ({count})
                </option>
              ))}
            </select>
          </div>

          {/* BHK Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 uppercase block">
              BHK Configuration
            </label>
            <select
              value={selectedBhk}
              onChange={(e) => setSelectedBhk(e.target.value)}
              className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              <option value="All">All BHK Sizes</option>
              {bhkOptions.map((bhk) => (
                <option key={bhk} value={String(bhk)}>
                  {bhk} BHK
                </option>
              ))}
            </select>
          </div>

          {/* Furnishing Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 uppercase block">
              Furnishing Status
            </label>
            <select
              value={selectedFurnishing}
              onChange={(e) => setSelectedFurnishing(e.target.value)}
              className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#144234]"
            >
              <option value="All">All Furnishing</option>
              <option value="Semi-Furnished">Semi-Furnished</option>
              <option value="Unfurnished">Unfurnished</option>
              <option value="Furnished">Furnished</option>
            </select>
          </div>

          {/* Rent Range Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 uppercase block">
              Rent Range (₹/mo)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                min={0}
                placeholder={datasetRentBounds.min ? `Min ₹${datasetRentBounds.min}` : 'Min'}
                value={minRentInput}
                onChange={(e) => setMinRentInput(e.target.value)}
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-[#144234]"
              />
              <input
                type="number"
                min={0}
                placeholder={datasetRentBounds.max ? `Max ₹${datasetRentBounds.max}` : 'Max'}
                value={maxRentInput}
                onChange={(e) => setMaxRentInput(e.target.value)}
                className="w-full text-xs p-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-[#144234]"
              />
            </div>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          Loading historical Bengaluru rental records from database...
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-sm text-rose-900 flex items-start gap-3"
        >
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">API Load Error — Unable to Fetch Historical Dataset</div>
            <p className="text-xs text-rose-800">{loadError}</p>
          </div>
        </div>
      ) : (
        <>
          {/* Low-Sample Warning when filtered locality or slice has < 5 records */}
          {selectedLocality !== 'All Localities' && filteredRecords.length > 0 && filteredRecords.length < 5 && (
            <div
              role="note"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Low-Sample Locality Warning ({selectedLocality}): </span>
                This locality has only <strong>{filteredRecords.length}</strong>{' '}
                {filteredRecords.length === 1 ? 'record' : 'records'} in the filtered{' '}
                {datasetMeta.datasetPeriod} dataset (fewer than 5). All records are preserved below, but small sample counts are not statistically representative of the locality.
              </div>
            </div>
          )}

          {/* KPI Strip */}
          <section aria-label={`Historical KPI Summary (${datasetMeta.datasetPeriod})`} className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <h2 className="font-bold uppercase tracking-wider text-slate-600">
                Historical KPI Summary ({datasetMeta.datasetPeriod})
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                Archival snapshot metrics · Not current prices
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
                <div className="text-[11px] text-slate-400 uppercase font-semibold">
                  Historical Records
                </div>
                <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                  {metrics.count}
                </div>
                <div className="text-[10px] text-slate-500">
                  of {records.length} ({datasetMeta.datasetPeriod})
                </div>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
                <div className="text-[11px] text-[#144234] uppercase font-semibold flex items-center gap-1">
                  <IndianRupee className="w-3.5 h-3.5" />
                  <span>Median Rent</span>
                </div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#144234]">
                  ₹{metrics.medianRent.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-slate-500">{datasetMeta.datasetPeriod} snapshot</div>
              </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <div className="text-[11px] text-slate-400 uppercase font-semibold">
                Average Rent
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900">
                ₹{metrics.avgRent.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-slate-500">Mean across {metrics.count} rows</div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1 lg:col-span-2">
              <div className="text-[11px] text-slate-400 uppercase font-semibold flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>Historical Listing Date Range</span>
              </div>
              <div className="text-sm sm:text-base font-bold font-mono text-slate-900 pt-0.5">
                {metrics.earliestDate && metrics.latestDate
                  ? `${formatDateDisplay(metrics.earliestDate)} – ${formatDateDisplay(metrics.latestDate)}`
                  : 'No matching dates'}
              </div>
              <div className="text-[10px] text-slate-500">
                Observed rent range: ₹{metrics.minRent.toLocaleString('en-IN')} – ₹{metrics.maxRent.toLocaleString('en-IN')}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <div className="text-[11px] text-slate-400 uppercase font-semibold flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                <span>Localities</span>
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                {metrics.uniqueLocalities}
              </div>
              <div className="text-[10px] text-slate-500">
                {filteredRecords.length === records.length
                  ? 'distinct Bengaluru neighborhoods'
                  : `of ${localityOptions.length} distinct localities`}
              </div>
            </div>
            </div>
          </section>

          {filteredRecords.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                No historical records match the selected filters.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-semibold text-[#144234] underline"
              >
                Clear filters to view all {records.length} historical records
              </button>
            </div>
          ) : (
            <>
              {/* 4 Reactive Charts Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Rent by BHK */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Rent by BHK ({datasetMeta.datasetPeriod} Historical Snapshot)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Median and average monthly rent in INR grouped by BHK configuration
                    </p>
                  </div>
                  <div className="flex-1 min-h-[260px] relative">
                    <canvas ref={bhkRentChartRef} />
                  </div>
                </div>

                {/* Rent Distribution Histogram */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Rent Distribution Chart ({datasetMeta.datasetPeriod})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Frequency of historical listings across monthly rent brackets
                    </p>
                  </div>
                  <div className="flex-1 min-h-[260px] relative">
                    <canvas ref={rentDistChartRef} />
                  </div>
                </div>

                {/* Rent by Locality */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Rent by Locality (Top {topLocalities.length} by Volume · {datasetMeta.datasetPeriod})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Median and average historical rent for top Bengaluru localities in the filtered view
                    </p>
                  </div>
                  <div className="flex-1 min-h-[320px] relative">
                    <canvas ref={localityRentChartRef} />
                  </div>
                </div>

                {/* Furnishing Distribution */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col">
                  <div className="mb-3">
                    <h3 className="text-sm font-bold text-slate-900">
                      Furnishing Distribution ({datasetMeta.datasetPeriod})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Share of Semi-Furnished, Unfurnished, and Furnished historical listings
                    </p>
                  </div>
                  <div className="flex-1 min-h-[260px] relative">
                    <canvas ref={furnishingChartRef} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-3 mt-3 border-t border-slate-100 text-center text-xs">
                    {(['Semi-Furnished', 'Unfurnished', 'Furnished'] as const).map((status) => {
                      const cnt = furnishingBreakdown[status] || 0;
                      const pct =
                        filteredRecords.length > 0
                          ? ((cnt / filteredRecords.length) * 100).toFixed(1)
                          : '0.0';
                      return (
                        <div key={status} className="p-2 rounded-lg bg-slate-50">
                          <div className="text-[11px] text-slate-500 font-medium">{status}</div>
                          <div className="font-mono font-bold text-slate-900">{cnt}</div>
                          <div className="text-[10px] text-slate-400">{pct}%</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* BHK & Locality Statistical Summary Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* BHK Stats Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Home className="w-4 h-4 text-[#144234]" />
                      <span>Rent Breakdown by BHK</span>
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500">Actual 2022 values</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 uppercase text-[10px] font-semibold">
                          <th className="py-2 px-3">BHK</th>
                          <th className="py-2 px-3">Records</th>
                          <th className="py-2 px-3">Median Rent</th>
                          <th className="py-2 px-3">Average Rent</th>
                          <th className="py-2 px-3">Median Area</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bhkBreakdown.map((b) => (
                          <tr key={b.bhk} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-bold text-slate-900">{b.label}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-700">{b.count}</td>
                            <td className="py-2.5 px-3 font-mono font-bold text-[#144234]">
                              ₹{b.medianRent.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700">
                              ₹{b.avgRent.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {b.medianSize} sq.ft
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Locality Stats Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#144234]" />
                      <span>Top Localities Summary ({datasetMeta.datasetPeriod})</span>
                    </h3>
                    <span className="text-[11px] text-slate-500">Click locality to filter</span>
                  </div>
                  {lowSampleLocalityCount > 0 && (
                    <p className="text-[11px] text-amber-900 bg-amber-50/80 border border-amber-200 rounded-lg px-3 py-1.5">
                      Low-sample notice: <strong>{lowSampleLocalityCount}</strong> of{' '}
                      {localityBreakdown.length} localities in this view have fewer than 5 records. Records are retained transparently, but small samples are not statistically representative.
                    </p>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 uppercase text-[10px] font-semibold">
                          <th className="py-2 px-3">Locality</th>
                          <th className="py-2 px-3">Records</th>
                          <th className="py-2 px-3">Median Rent</th>
                          <th className="py-2 px-3">Avg Rent</th>
                          <th className="py-2 px-3">Median Area</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {topLocalities.map((loc) => (
                          <tr key={loc.locality} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() => setSelectedLocality(loc.locality)}
                                className="font-semibold text-slate-900 hover:text-[#144234] underline decoration-slate-300 text-left"
                              >
                                {loc.locality}
                              </button>
                              {loc.count < 5 && (
                                <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-900">
                                  Low sample (&lt; 5)
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700">{loc.count}</td>
                            <td className="py-2 px-3 font-mono font-bold text-[#144234]">
                              ₹{loc.medianRent.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700">
                              ₹{loc.avgRent.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-600">
                              {loc.medianSize} sq.ft
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Paginated Raw Historical Records Explorer */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 border-b border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Dataset Records Explorer ({datasetMeta.datasetPeriod})
                      </h3>
                      <p className="text-xs text-slate-500">
                        Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                        {Math.min(currentPage * PAGE_SIZE, filteredRecords.length)} of{' '}
                        {filteredRecords.length} historical archival records (not available for live enquiry)
                      </p>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        disabled={currentPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                        aria-label="Previous page"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="font-mono text-slate-700">
                        Page {currentPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={currentPage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                        aria-label="Next page"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-1.5">
                    <strong>Historical Point of Contact: Contact Owner / Contact Agent</strong> — Historical 2022 dataset category only. This is not an active contact channel or verified property contact. These values are not active contact channels or live enquiry links.
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 uppercase text-[10px] font-semibold">
                        <th className="py-2.5 px-3">Record ID</th>
                        <th className="py-2.5 px-3">Posted On</th>
                        <th className="py-2.5 px-3">BHK</th>
                        <th className="py-2.5 px-3">Locality</th>
                        <th className="py-2.5 px-3">Rent (₹/mo)</th>
                        <th className="py-2.5 px-3">Area & Type</th>
                        <th className="py-2.5 px-3">Floor</th>
                        <th className="py-2.5 px-3">Furnishing</th>
                        <th className="py-2.5 px-3">2022 CSV Tenant &amp; Contact Type (Inactive)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                            {rec.id}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                            {rec.postedOn}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {rec.bhk} BHK ({rec.bathrooms} Bath)
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 font-medium">{rec.locality}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-[#144234]">
                            ₹{rec.rent.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            <span className="font-mono">{rec.sizeSqFt} sq.ft</span> · {rec.areaType}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{rec.floor}</td>
                          <td className="py-2.5 px-3 text-slate-700">{rec.furnishingStatus}</td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {rec.tenantPreferred} · {rec.pointOfContact}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
