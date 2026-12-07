/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Compass,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Eye,
  Database,
  AlertCircle,
} from 'lucide-react';
import type { VirtualTourSpec } from '../../types/property';
import { DEFAULT_FALLBACK_IMAGE, sanitizeSafeImageUrl } from '../../utils/imageUtils';

interface PanoramaViewerProps {
  tour: VirtualTourSpec;
  propertyName: string;
  heightClass?: string;
}

export const PanoramaViewer: React.FC<PanoramaViewerProps> = ({
  tour,
  propertyName,
  heightClass = 'h-72 sm:h-96',
}) => {
  const scenes = tour.scenes.length > 0 ? tour.scenes : [];
  const [sceneIndex, setSceneIndex] = useState(0);
  const [yaw, setYaw] = useState(0); // -100 to 100 offset %
  const [pitch, setPitch] = useState(0); // -25 to 25 deg
  const [zoom, setZoom] = useState(1.15);
  const [autoRotate, setAutoRotate] = useState(false);
  const [vrSplitMode, setVrSplitMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const activeScene = scenes[sceneIndex] || scenes[0];

  useEffect(() => {
    setSceneIndex(0);
    setYaw(scenes[0]?.defaultYaw ?? 0);
    setPitch(0);
    setZoom(1.15);
  }, [propertyName, tour.label]);

  useEffect(() => {
    if (!autoRotate || !activeScene?.isPanorama) return;
    const timer = window.setInterval(() => {
      setYaw((prev) => {
        const next = prev + 0.35;
        return next > 100 ? -100 : next;
      });
    }, 32);
    return () => window.clearInterval(timer);
  }, [autoRotate, activeScene?.isPanorama]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  if (!activeScene) {
    return (
      <div className="p-8 rounded-xl bg-slate-100 border border-slate-200 text-center text-xs text-slate-500">
        No tour media or listing photographs are attached to this property yet.
      </div>
    );
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(true);
    setAutoRotate(false);
    dragStartRef.current = { x: e.clientX, y: e.clientY, yaw, pitch };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const nextYaw = Math.max(-100, Math.min(100, dragStartRef.current.yaw - dx * 0.22));
    const nextPitch = Math.max(-24, Math.min(24, dragStartRef.current.pitch + dy * 0.14));
    setYaw(nextYaw);
    setPitch(nextPitch);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked inside embedded preview iframes; ignore cleanly
    }
  };

  const compassDegrees = Math.round(((yaw + 100) / 200) * 360) % 360;

  const renderViewport = (keySuffix: string) => (
    <div
      key={keySuffix}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative w-full h-full overflow-hidden select-none touch-none ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      <img
        src={sanitizeSafeImageUrl(activeScene.imageUrl) || DEFAULT_FALLBACK_IMAGE}
        alt={`${propertyName} - ${activeScene.title}`}
        draggable={false}
        referrerPolicy="no-referrer"
        onError={(e) => {
          e.currentTarget.src = DEFAULT_FALLBACK_IMAGE;
        }}
        style={{
          transform: `scale(${zoom}) translate(${-yaw * 0.18}%, ${pitch * 0.45}%)`,
          transition: isDragging ? 'none' : 'transform 120ms ease-out',
        }}
        className="w-full h-full object-cover will-change-transform"
      />
    </div>
  );

  return (
    <div ref={containerRef} className="space-y-3">
      {/* Main Interactive Viewport */}
      <div
        className={`relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 ${
          isFullscreen ? 'h-[82vh]' : heightClass
        }`}
      >
        <div className={`w-full h-full grid ${vrSplitMode ? 'grid-cols-2 gap-0.5 bg-black' : 'grid-cols-1'}`}>
          {renderViewport('primary')}
          {vrSplitMode && renderViewport('sbs-right')}
        </div>

        {/* Top Provenance Disclosure Badge (Honesty Requirement) */}
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border backdrop-blur-xs flex items-center gap-1.5 shadow-xs ${
              tour.isSampleMedia
                ? 'bg-amber-50/95 text-amber-950 border-amber-300'
                : 'bg-slate-900/85 text-white border-slate-700'
            }`}
          >
            {tour.isSampleMedia ? (
              <Database className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            )}
            <span>{tour.label}</span>
          </div>

          <div className="px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-mono tabular-nums backdrop-blur-xs flex items-center gap-1.5 border border-white/15">
            <Compass className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {activeScene.isPanorama ? `360° Pan · ${compassDegrees}°` : 'High-Res Photo'}
            </span>
          </div>
        </div>

        {/* Bottom Interactive Controls Bar */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent p-3 pt-8 flex flex-wrap items-center justify-between gap-2 text-white">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">{activeScene.title}</div>
            <div className="text-[11px] text-slate-300 truncate">
              {activeScene.caption || 'Drag viewport to pan across view'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {scenes.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setSceneIndex((i) => (i - 1 + scenes.length) % scenes.length)}
                  aria-label="Previous scene"
                  className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSceneIndex((i) => (i + 1) % scenes.length)}
                  aria-label="Next scene"
                  className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {activeScene.isPanorama && (
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`px-2 py-1 rounded-md flex items-center gap-1 font-medium transition-colors ${
                  autoRotate ? 'bg-[#10B981] text-slate-950' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>Auto-Pan</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1.0, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYaw(activeScene.defaultYaw ?? 0);
                setPitch(0);
                setZoom(1.15);
                setAutoRotate(false);
              }}
              aria-label="Reset camera view"
              className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setVrSplitMode((v) => !v)}
              className={`px-2 py-1 rounded-md flex items-center gap-1 font-medium transition-colors ${
                vrSplitMode ? 'bg-[#10B981] text-slate-950' : 'bg-white/15 hover:bg-white/25'
              }`}
              title="Toggle Split-Screen Stereo VR Preview"
            >
              <Eye className="w-3 h-3" />
              <span>VR Split</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Scene Switcher Thumbnails */}
      {scenes.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {scenes.map((scene, idx) => (
            <button
              key={scene.id}
              type="button"
              onClick={() => {
                setSceneIndex(idx);
                setYaw(scene.defaultYaw ?? 0);
                setPitch(0);
              }}
              className={`shrink-0 flex items-center gap-2 p-1.5 rounded-lg border text-left transition-colors ${
                idx === sceneIndex
                  ? 'border-[#144234] bg-[#144234]/8 text-[#144234]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <img
                src={sanitizeSafeImageUrl(scene.imageUrl) || DEFAULT_FALLBACK_IMAGE}
                alt={scene.title}
                onError={(e) => {
                  e.currentTarget.src = DEFAULT_FALLBACK_IMAGE;
                }}
                className="w-12 h-9 rounded object-cover shrink-0 bg-slate-100"
              />
              <div className="max-w-[140px]">
                <div className="text-[11px] font-semibold truncate">{scene.title}</div>
                <div className="text-[10px] text-slate-400">
                  {scene.isPanorama ? '360° Scene' : 'Still Photo'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
