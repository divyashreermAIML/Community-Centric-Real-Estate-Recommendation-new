import React from 'react';
import { Property } from '../../types/property';
import { GitCompare, X, ArrowRight } from 'lucide-react';

interface CompareBarProps {
  compareProperties: Property[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onOpenCompare: () => void;
}

export const CompareBar: React.FC<CompareBarProps> = ({
  compareProperties,
  onRemove,
  onClear,
  onOpenCompare
}) => {
  if (compareProperties.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-4xl w-[94%] bg-slate-900 text-white p-3 sm:p-4 rounded-2xl shadow-2xl border border-slate-700/80 flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
      <div className="flex items-center gap-3 overflow-x-auto py-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 shrink-0">
          <GitCompare className="w-4 h-4 text-emerald-400" />
          <span>Compare ({compareProperties.length}/4):</span>
        </div>

        <div className="flex items-center gap-2">
          {compareProperties.map(p => (
            <div
              key={p.id}
              className="flex items-center gap-2 bg-slate-800/90 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 shrink-0"
            >
              <span className="truncate max-w-[120px] sm:max-w-[160px] font-medium text-slate-200">
                {p.name}
              </span>
              <button
                type="button"
                onClick={() => onRemove(p.id)}
                className="text-slate-400 hover:text-white transition-colors"
                aria-label={`Remove ${p.name}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {compareProperties.length === 1 && (
          <span className="hidden sm:inline text-[11px] text-amber-300 font-medium mr-1">
            Select 1 more property to compare
          </span>
        )}
        {compareProperties.length >= 4 && (
          <span className="hidden sm:inline text-[11px] text-emerald-300 font-medium mr-1">
            Max 4 selected
          </span>
        )}
        <button
          type="button"
          onClick={onClear}
          className="text-xs text-slate-400 hover:text-white px-2 py-1 transition-colors"
        >
          Clear All
        </button>

        <button
          type="button"
          onClick={onOpenCompare}
          disabled={compareProperties.length < 2}
          className={`px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all ${
            compareProperties.length >= 2
              ? 'bg-[#10B981] text-slate-950 hover:bg-[#059669] hover:text-white shadow-sm cursor-pointer'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
          }`}
        >
          <span>Compare Now</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
