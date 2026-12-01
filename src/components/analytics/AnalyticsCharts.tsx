import React, { useEffect, useRef } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
  BarController,
  DoughnutController,
  LineController
} from 'chart.js';
import { Property, RecommendationResult } from '../../types/property';
import { getDatasetCounts, getPropertySourceInfo } from '../../utils/propertySource';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
  BarController,
  DoughnutController,
  LineController
);

interface AnalyticsChartsProps {
  properties: Property[];
  recommendations: RecommendationResult[];
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({ properties, recommendations }) => {
  const categoryBarRef = useRef<HTMLCanvasElement | null>(null);
  const categoryPieRef = useRef<HTMLCanvasElement | null>(null);
  const communityScoreRef = useRef<HTMLCanvasElement | null>(null);
  const rentDistributionRef = useRef<HTMLCanvasElement | null>(null);
  const suitabilityRef = useRef<HTMLCanvasElement | null>(null);
  const verificationRef = useRef<HTMLCanvasElement | null>(null);

  // References to Chart instances to allow clean updates & destruction
  const chartInstances = useRef<{ [key: string]: ChartJS | null }>({});

  useEffect(() => {
    // Destroy previous chart instances
    Object.values(chartInstances.current).forEach(c => c?.destroy());
    chartInstances.current = {};

    // 1. DATA COMPUTATION
    // Category counts & average rents
    const counts = { 'Student PG': 0, 'Residential': 0, 'Commercial': 0 };
    const rentSums = { 'Student PG': 0, 'Residential': 0, 'Commercial': 0 };

    properties.forEach(p => {
      if (counts[p.category] !== undefined) {
        counts[p.category]++;
        rentSums[p.category] += p.rent;
      }
    });

    const avgRents = {
      'Student PG': counts['Student PG'] ? Math.round(rentSums['Student PG'] / counts['Student PG']) : 0,
      'Residential': counts['Residential'] ? Math.round(rentSums['Residential'] / counts['Residential']) : 0,
      'Commercial': counts['Commercial'] ? Math.round(rentSums['Commercial'] / counts['Commercial']) : 0
    };

    // --- CHART 1: Category Bar Chart (Counts & Avg Rent) ---
    if (categoryBarRef.current) {
      chartInstances.current.categoryBar = new ChartJS(categoryBarRef.current, {
        type: 'bar',
        data: {
          labels: ['Student PG', 'Residential', 'Commercial'],
          datasets: [
            {
              label: 'Property Count',
              data: [counts['Student PG'], counts['Residential'], counts['Commercial']],
              backgroundColor: '#144234',
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#0F172A',
              padding: 10,
              titleFont: { size: 12, weight: 'bold' }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: { stepSize: 1, font: { family: "'JetBrains Mono', monospace" } },
              grid: { color: '#F1F5F9' }
            },
            x: {
              grid: { display: false }
            }
          }
        }
      });
    }

    // --- CHART 2: Category Distribution (Doughnut / Pie) ---
    if (categoryPieRef.current) {
      chartInstances.current.categoryPie = new ChartJS(categoryPieRef.current, {
        type: 'doughnut',
        data: {
          labels: ['Student PG', 'Residential', 'Commercial'],
          datasets: [
            {
              data: [counts['Student PG'], counts['Residential'], counts['Commercial']],
              backgroundColor: ['#059669', '#144234', '#0f766e'],
              borderWidth: 2,
              borderColor: '#ffffff'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 12, font: { size: 11, family: "'Plus Jakarta Sans', sans-serif" } }
            }
          }
        }
      });
    }

    // --- CHART 3: Community Score by Locality / Property (excludes unknown scores) ---
    if (communityScoreRef.current) {
      // Top 8 properties with measured community scores
      const topCommunity = [...properties]
        .filter((p) => !getPropertySourceInfo(p).communityDataUnknown && p.communityScore > 0)
        .sort((a, b) => b.communityScore - a.communityScore)
        .slice(0, 8);

      chartInstances.current.community = new ChartJS(communityScoreRef.current, {
        type: 'bar',
        data: {
          labels: topCommunity.map(p => p.name.length > 18 ? p.name.slice(0, 18) + '...' : p.name),
          datasets: [
            {
              label: 'Community Score',
              data: topCommunity.map(p => p.communityScore),
              backgroundColor: '#10B981',
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `Score: ${ctx.raw}/100`
              }
            }
          },
          scales: {
            x: {
              min: 50,
              max: 100,
              ticks: { stepSize: 10, font: { family: "'JetBrains Mono', monospace" } },
              grid: { color: '#F1F5F9' }
            },
            y: {
              grid: { display: false },
              ticks: { font: { size: 11 } }
            }
          }
        }
      });
    }

    // --- CHART 4: Monthly Rent Comparison (Average Rent by Category) ---
    if (rentDistributionRef.current) {
      chartInstances.current.rent = new ChartJS(rentDistributionRef.current, {
        type: 'bar',
        data: {
          labels: ['Student PG', 'Residential', 'Commercial'],
          datasets: [
            {
              label: 'Average Rent (₹/mo)',
              data: [avgRents['Student PG'], avgRents['Residential'], avgRents['Commercial']],
              backgroundColor: ['#34d399', '#059669', '#144234'],
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `Avg Rent: ₹${Number(ctx.raw).toLocaleString('en-IN')}/mo`
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: {
                callback: (val) => `₹${Number(val) / 1000}k`,
                font: { family: "'JetBrains Mono', monospace" }
              },
              grid: { color: '#F1F5F9' }
            },
            x: { grid: { display: false } }
          }
        }
      });
    }

    // --- CHART 5: MCDA Suitability Scores ---
    if (suitabilityRef.current && recommendations.length > 0) {
      const topSuitability = recommendations.slice(0, 8);
      chartInstances.current.suitability = new ChartJS(suitabilityRef.current, {
        type: 'bar',
        data: {
          labels: topSuitability.map(r => r.property.name.length > 16 ? r.property.name.slice(0, 16) + '...' : r.property.name),
          datasets: [
            {
              label: 'Suitability Score',
              data: topSuitability.map(r => r.suitabilityScore),
              backgroundColor: '#047857',
              borderRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `MCDA Score: ${ctx.raw}/100`
              }
            }
          },
          scales: {
            y: {
              min: 0,
              max: 100,
              ticks: { font: { family: "'JetBrains Mono', monospace" } },
              grid: { color: '#F1F5F9' }
            },
            x: {
              grid: { display: false },
              ticks: { font: { size: 10 }, maxRotation: 45, minRotation: 45 }
            }
          }
        }
      });
    }

    // --- CHART 6: Data Provenance & Verification Breakdown ---
    if (verificationRef.current) {
      const datasetCounts = getDatasetCounts(properties);

      chartInstances.current.verification = new ChartJS(verificationRef.current, {
        type: 'doughnut',
        data: {
          labels: ['Sample Dataset', 'Verified Listing', 'Pending Verification', 'Rejected'],
          datasets: [
            {
              data: [
                datasetCounts.sampleCount,
                datasetCounts.verifiedCount,
                datasetCounts.pendingCount,
                datasetCounts.rejectedCount,
              ],
              backgroundColor: ['#f59e0b', '#10b981', '#64748b', '#e11d48'],
              borderWidth: 2,
              borderColor: '#ffffff'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 12, font: { size: 11 } }
            }
          }
        }
      });
    }

    return () => {
      Object.values(chartInstances.current).forEach(c => c?.destroy());
    };
  }, [properties, recommendations]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {/* Chart 1: Category Count */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Property Categories Breakdown</h4>
          <p className="text-xs text-slate-500">Total catalogued properties per segment</p>
        </div>
        <div className="h-60">
          <canvas ref={categoryBarRef} />
        </div>
      </div>

      {/* Chart 2: Category Distribution */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Category Share Ratio</h4>
          <p className="text-xs text-slate-500">Proportional mix in Bengaluru dataset</p>
        </div>
        <div className="h-60 flex items-center justify-center">
          <canvas ref={categoryPieRef} />
        </div>
      </div>

      {/* Chart 3: Average Rent */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Monthly Rent by Category</h4>
          <p className="text-xs text-slate-500">Average benchmark rates across segments</p>
        </div>
        <div className="h-60">
          <canvas ref={rentDistributionRef} />
        </div>
      </div>

      {/* Chart 4: Community Score Chart */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Community Score Rankings</h4>
          <p className="text-xs text-slate-500">Measured safety, walkability & transit scores (excludes Unknown)</p>
        </div>
        <div className="h-60">
          <canvas ref={communityScoreRef} />
        </div>
      </div>

      {/* Chart 5: Suitability Score Chart */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Suitability Scores (Top Ranked)</h4>
          <p className="text-xs text-slate-500">Multi-criteria score based on active preferences</p>
        </div>
        <div className="h-60">
          <canvas ref={suitabilityRef} />
        </div>
      </div>

      {/* Chart 6: Verification Status & Provenance */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="mb-4">
          <h4 className="text-sm font-bold text-slate-900">Data Source & Verification Mix</h4>
          <p className="text-xs text-slate-500">Sample datasets separated from verified listings</p>
        </div>
        <div className="h-60 flex items-center justify-center">
          <canvas ref={verificationRef} />
        </div>
      </div>
    </div>
  );
};
