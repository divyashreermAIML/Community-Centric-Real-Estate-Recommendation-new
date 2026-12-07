import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Property } from '../../types/property';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../../utils/imageUtils';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  isApprovedPublicProperty,
} from '../../utils/propertySource';
import { getPropertyDemoEnrichment } from '../../utils/demoEnrichment';
import { getDisplayPriceInfo } from '../../utils/marketplaceHelpers';

interface LeafletMapProps {
  properties: Property[];
  onSelectProperty: (property: Property) => void;
  onInspectProperty?: (property: Property) => void;
  selectedProperty?: Property | null;
  height?: string;
}

const APPROVED_LOCAL_IMAGE_PATH = /^\/images\/[a-zA-Z0-9][a-zA-Z0-9/._-]*$/;

export function sanitizePopupImageUrl(
  rawUrl?: string | null,
  category?: Property['category'] | string
): string {
  const categoryFallback =
    (category && CATEGORY_FALLBACK_IMAGES[category]) || DEFAULT_FALLBACK_IMAGE;
  const candidate = resolvePropertyImageUrl(rawUrl, category).trim();

  if (!candidate) {
    return categoryFallback;
  }

  // Allow only approved local /images/ paths without traversal or query/fragment injection
  if (
    candidate.startsWith('/images/') &&
    !candidate.startsWith('//') &&
    !candidate.includes('..') &&
    !candidate.includes('\\') &&
    APPROVED_LOCAL_IMAGE_PATH.test(candidate)
  ) {
    return candidate;
  }

  // Allow only explicit http: or https: URLs
  if (!candidate.startsWith('//')) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch {
      return categoryFallback;
    }
  }

  return categoryFallback;
}

function buildMarkerIconElement(
  config: { bg: string; label: string },
  rent: number
): HTMLDivElement {
  const badge = document.createElement('div');
  badge.style.backgroundColor = config.bg;
  badge.style.color = '#ffffff';
  badge.style.fontWeight = '700';
  badge.style.fontSize = '11px';
  badge.style.fontFamily = "'Plus Jakarta Sans', sans-serif";
  badge.style.padding = '4px 8px';
  badge.style.borderRadius = '6px';
  badge.style.boxShadow = '0 4px 10px rgba(0,0,0,0.25)';
  badge.style.display = 'inline-flex';
  badge.style.alignItems = 'center';
  badge.style.gap = '4px';
  badge.style.border = '2px solid #ffffff';
  badge.style.whiteSpace = 'nowrap';
  badge.style.cursor = 'pointer';

  const labelSpan = document.createElement('span');
  labelSpan.textContent = config.label;

  const rentSpan = document.createElement('span');
  rentSpan.style.opacity = '0.9';
  rentSpan.style.fontFamily = 'monospace';
  rentSpan.textContent = `₹${(Number(rent || 0) / 1000).toFixed(0)}k`;

  badge.append(labelSpan, rentSpan);
  return badge;
}

export function buildSafePopupElement(
  property: Property,
  onSelectProperty: (property: Property) => void
): HTMLDivElement {
  const container = document.createElement('div');
  container.style.fontFamily = "'Plus Jakarta Sans', sans-serif";
  container.style.minWidth = '240px';
  container.style.maxWidth = '280px';
  container.style.padding = '12px';

  const imageWrapper = document.createElement('div');
  imageWrapper.style.position = 'relative';
  imageWrapper.style.width = '100%';
  imageWrapper.style.height = '110px';
  imageWrapper.style.borderRadius = '8px';
  imageWrapper.style.overflow = 'hidden';
  imageWrapper.style.marginBottom = '8px';
  imageWrapper.style.background = '#e2e8f0';

  const enrichment = getPropertyDemoEnrichment(property);
  const priceInfo = getDisplayPriceInfo(property);
  const safeImgUrl = sanitizePopupImageUrl(enrichment.image.imageUrl || property.imageUrl, property.category);
  const categoryFallback = sanitizePopupImageUrl(
    enrichment.image.fallbackUrl || CATEGORY_FALLBACK_IMAGES[property.category] || DEFAULT_FALLBACK_IMAGE,
    property.category
  );
  const defaultFallback = sanitizePopupImageUrl(DEFAULT_FALLBACK_IMAGE, property.category);

  const img = document.createElement('img');
  img.src = safeImgUrl;
  img.alt = property.name || 'Property image';
  img.referrerPolicy = 'no-referrer';
  img.style.width = '100%';
  img.style.height = '100%';
  img.style.objectFit = 'cover';

  let fallbackStage =
    safeImgUrl === defaultFallback ? 2 : safeImgUrl === categoryFallback ? 1 : 0;

  img.addEventListener('error', () => {
    if (fallbackStage === 0) {
      fallbackStage = 1;
      img.src = categoryFallback;
    } else if (fallbackStage === 1) {
      fallbackStage = 2;
      img.src = defaultFallback;
    }
  });

  imageWrapper.appendChild(img);

  const imgCaptionEl = document.createElement('div');
  imgCaptionEl.style.fontSize = '9.5px';
  imgCaptionEl.style.color = enrichment.image.isIllustrative ? '#0f2744' : '#475569';
  imgCaptionEl.style.marginBottom = '6px';
  imgCaptionEl.style.lineHeight = '1.25';
  imgCaptionEl.textContent = enrichment.image.label;

  const sourceInfo = getPropertySourceInfo(property);
  const configLabel = getGenuineConfigurationLabel(property);

  const metaEl = document.createElement('div');
  metaEl.style.fontSize = '10px';
  metaEl.style.color = '#144234';
  metaEl.style.fontWeight = '600';
  metaEl.style.textTransform = 'uppercase';
  metaEl.textContent = `${property.category} · ${configLabel} · ${property.locality}`;

  const titleEl = document.createElement('div');
  titleEl.style.fontSize = '13px';
  titleEl.style.fontWeight = '700';
  titleEl.style.color = '#0f172a';
  titleEl.style.margin = '2px 0 6px 0';
  titleEl.style.lineHeight = '1.3';
  titleEl.textContent = property.name;

  const metricsRow = document.createElement('div');
  metricsRow.style.display = 'flex';
  metricsRow.style.justifyContent = 'space-between';
  metricsRow.style.alignItems = 'baseline';
  metricsRow.style.marginBottom = '6px';

  const rentEl = document.createElement('span');
  rentEl.style.fontSize = '14px';
  rentEl.style.fontWeight = '700';
  rentEl.style.color = '#144234';
  rentEl.style.fontFamily = 'monospace';
  rentEl.appendChild(document.createTextNode(priceInfo.formattedPrimary));

  const rentUnitEl = document.createElement('span');
  rentUnitEl.style.fontSize = '11px';
  rentUnitEl.style.fontWeight = 'normal';
  rentUnitEl.style.color = '#64748b';
  rentUnitEl.style.marginLeft = '2px';
  rentUnitEl.textContent = priceInfo.transactionType === 'Rent' ? '/mo' : '';
  rentEl.appendChild(rentUnitEl);

  const scoreEl = document.createElement('span');
  scoreEl.style.fontSize = '11px';
  scoreEl.style.color = sourceInfo.communityDataUnknown || !enrichment.community.available ? '#92400e' : '#475569';
  scoreEl.style.fontWeight = '600';
  scoreEl.textContent =
    sourceInfo.communityDataUnknown || !enrichment.community.available
      ? 'Community: Unknown'
      : `Score: ${enrichment.community.scoreOutOfTen?.toFixed(1)}/10`;

  metricsRow.append(rentEl, scoreEl);

  const depositEl = document.createElement('div');
  depositEl.style.fontSize = '10.5px';
  depositEl.style.color = '#334155';
  depositEl.style.marginBottom = '4px';
  depositEl.textContent = `Deposit: ${enrichment.deposit.displayValue} (${enrichment.deposit.label})`;

  const distanceEl = document.createElement('div');
  distanceEl.style.fontSize = '11px';
  distanceEl.style.color = Number.isFinite(property.distance) && property.distance >= 0 ? '#64748b' : '#92400e';
  distanceEl.style.marginBottom = '4px';
  distanceEl.textContent =
    Number.isFinite(property.distance) && property.distance >= 0
      ? `${property.distance} km from ${property.nearestHub || 'Local Hub'}`
      : property.nearestHub
        ? `${property.nearestHub} (Distance not verified)`
        : 'Hub distance not verified';

  const coordNoticeEl = document.createElement('div');
  coordNoticeEl.style.fontSize = '10px';
  coordNoticeEl.style.color = enrichment.coordinates.isApproximateLocalityCenter ? '#0f2744' : '#475569';
  coordNoticeEl.style.marginBottom = '6px';
  coordNoticeEl.textContent = `${enrichment.coordinates.formattedCoords} · ${enrichment.coordinates.label}`;

  const provenanceEl = document.createElement('div');
  provenanceEl.style.fontSize = '10px';
  provenanceEl.style.fontWeight = '600';
  provenanceEl.style.marginBottom = '8px';
  provenanceEl.style.color =
    sourceInfo.verificationTone === 'verified'
      ? '#047857'
      : sourceInfo.verificationTone === 'rejected'
        ? '#be123c'
        : '#b45309';
  provenanceEl.textContent = sourceInfo.isGenuineManualImport
    ? `${sourceInfo.badgeLabel} · ${sourceInfo.availabilityInfo.shortBadgeLabel} · ${sourceInfo.sourceName}`
    : `${sourceInfo.badgeLabel} · ${sourceInfo.sourceLabel}`;

  const detailsBtn = document.createElement('button');
  detailsBtn.type = 'button';
  detailsBtn.style.width = '100%';
  detailsBtn.style.padding = '6px 12px';
  detailsBtn.style.backgroundColor = '#144234';
  detailsBtn.style.color = 'white';
  detailsBtn.style.fontSize = '11px';
  detailsBtn.style.fontWeight = '600';
  detailsBtn.style.border = 'none';
  detailsBtn.style.borderRadius = '6px';
  detailsBtn.style.cursor = 'pointer';
  detailsBtn.textContent = 'View Complete Details';
  detailsBtn.addEventListener('click', () => {
    onSelectProperty(property);
  });

  container.append(
    imageWrapper,
    imgCaptionEl,
    metaEl,
    titleEl,
    metricsRow,
    depositEl,
    distanceEl,
    coordNoticeEl,
    provenanceEl,
    detailsBtn
  );

  return container;
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  properties,
  onSelectProperty,
  onInspectProperty,
  selectedProperty,
  height = '600px'
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<{ [id: string]: L.Marker }>({});
  const onSelectPropertyRef = useRef(onSelectProperty);
  const onInspectPropertyRef = useRef(onInspectProperty);
  const selectedPropertyRef = useRef(selectedProperty);

  onSelectPropertyRef.current = onSelectProperty;
  onInspectPropertyRef.current = onInspectProperty;
  selectedPropertyRef.current = selectedProperty;

  useEffect(() => {
    if (!mapContainerRef.current) return;

    const selectedEnrichment = selectedProperty ? getPropertyDemoEnrichment(selectedProperty) : null;
    // Center coordinates for Bengaluru: [12.9716, 77.5946]
    const initialCenter: [number, number] =
      selectedEnrichment?.coordinates.coordinates || [12.9716, 77.5946];

    const initialZoom = selectedEnrichment?.coordinates.coordinates ? 14 : 12;

    // Create map instance
    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      scrollWheelZoom: true,
      zoomControl: true
    });

    mapInstanceRef.current = map;

    // Add OpenStreetMap TileLayer with proper attribution
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Invalidate size to ensure crisp rendering
    setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update markers when properties change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // Clear existing markers
    Object.values(markersRef.current).forEach(marker => marker.remove());
    markersRef.current = {};

    // Category styling definitions
    const categoryConfig = {
      'Student PG': { bg: '#059669', label: 'PG' },
      'Residential': { bg: '#144234', label: 'Res' },
      'Commercial': { bg: '#0f766e', label: 'Comm' }
    };

    // Enforce approved-only public map markers with valid coordinates
    const mappableItems = properties
      .filter(isApprovedPublicProperty)
      .map((property) => ({
        property,
        coords: getPropertyDemoEnrichment(property).coordinates.coordinates,
      }))
      .filter(
        (item): item is { property: Property; coords: [number, number] } =>
          item.coords !== null
      );

    mappableItems.forEach(({ property, coords }) => {
      const config = categoryConfig[property.category] || { bg: '#144234', label: 'Prop' };

      // Clean pin icon constructed with safe DOM elements
      const customIcon = L.divIcon({
        className: 'custom-property-pin',
        html: buildMarkerIconElement(config, property.rent),
        iconSize: [60, 28],
        iconAnchor: [30, 14]
      });

      const marker = L.marker(coords, { icon: customIcon }).addTo(map);
      const popupElement = buildSafePopupElement(property, (prop) => {
        onSelectPropertyRef.current(prop);
      });
      marker.bindPopup(popupElement);
      marker.on('click', () => {
        onInspectPropertyRef.current?.(property);
      });

      markersRef.current[property.id] = marker;
    });

    // Auto-fit bounds if we have properties and no specific one selected
    if (mappableItems.length > 0 && !selectedPropertyRef.current && map) {
      const group = L.featureGroup(Object.values(markersRef.current));
      map.fitBounds(group.getBounds().pad(0.1));
    }
  }, [properties]);

  // React to selectedProperty changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedProperty) return;

    const targetCoords = getPropertyDemoEnrichment(selectedProperty).coordinates.coordinates;
    if (!targetCoords) return;

    map.flyTo(targetCoords, 14, {
      duration: 1.2
    });

    const targetMarker = markersRef.current[selectedProperty.id];
    if (targetMarker) {
      targetMarker.openPopup();
    }
  }, [selectedProperty]);

  return (
    <div className="relative w-full rounded-2xl overflow-hidden border border-slate-200 shadow-xs bg-slate-50">
      <div 
        ref={mapContainerRef} 
        style={{ height, width: '100%' }}
        className="z-0"
      />

      {/* Map Legend Overlay */}
      <div className="absolute bottom-4 left-4 z-10 bg-white/95 backdrop-blur-xs p-3 rounded-xl border border-slate-200/90 shadow-md text-xs space-y-1.5 pointer-events-auto">
        <div className="font-semibold text-slate-800 text-[11px] uppercase tracking-wider">Map Legend</div>
        <div className="flex items-center gap-2 text-slate-600">
          <span className="w-2.5 h-2.5 rounded-full bg-[#059669]"></span>
          <span>Student PG (₹8.5k - ₹15k)</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <span className="w-2.5 h-2.5 rounded-full bg-[#144234]"></span>
          <span>Residential Home (₹36k - ₹65k)</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0f766e]"></span>
          <span>Commercial Space (₹95k - ₹180k)</span>
        </div>
        <div className="pt-1 text-[10px] text-slate-400 border-t border-slate-100">
          * Approved listings only · Popups display sample vs. verified source
        </div>
      </div>
    </div>
  );
};
