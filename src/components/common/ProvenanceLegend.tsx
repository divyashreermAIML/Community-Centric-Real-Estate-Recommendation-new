/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  PROVENANCE_STATE_META,
  type DataProvenanceState,
} from '../../utils/demoEnrichment';

interface ProvenanceLegendProps {
  compact?: boolean;
  title?: string;
}

const ORDERED_STATES: DataProvenanceState[] = [
  'original_source',
  'verified',
  'illustrative_demo',
  'historical',
  'unavailable',
];

export const ProvenanceLegend: React.FC<ProvenanceLegendProps> = ({
  compact = false,
  title = 'Data Provenance & Demo Enrichment Key',
}) => {
  if (compact) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-700">{title}:</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {ORDERED_STATES.map((state) => {
            const meta = PROVENANCE_STATE_META[state];
            return (
              <span
                key={state}
                className="inline-flex items-center gap-1.5 font-medium text-slate-700"
                title={meta.description}
              >
                <span className={`w-2 h-2 rounded-xs ${meta.dotColorClass}`} />
                <span className={meta.textClass}>{meta.shortLabel}</span>
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-slate-900">{title}</span>
        <span className="text-[11px] text-slate-500">
          Original records & verified attributes remain separate from illustrative academic enrichments
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
        {ORDERED_STATES.map((state) => {
          const meta = PROVENANCE_STATE_META[state];
          return (
            <div
              key={state}
              className={`p-2.5 rounded-lg border text-[11px] space-y-0.5 ${meta.surfaceClass}`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <span className={`w-2 h-2 rounded-xs shrink-0 ${meta.dotColorClass}`} />
                <span>{meta.shortLabel}</span>
              </div>
              <p className="text-[10px] opacity-85 leading-snug">{meta.description}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
