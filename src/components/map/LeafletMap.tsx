import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Property } from '../../types/property';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../../utils/imageUtils';

interface LeafletMapProps {
  properties: Property[];
  onSelectProperty: (property: Property) => void;
  selectedProperty?: Property | null;
  height?: string;
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  properties,
  onSelectProperty,
  selectedProperty,
  height = '600px'
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<{ [id: string]: L.Marker }>({});

  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Center coordinates for Bengaluru: [12.9716, 77.5946]
    const initialCenter: [number, number] = selectedProperty
      ? selectedProperty.coordinates
      : [12.9716, 77.5946];

    const initialZoom = selectedProperty ? 14 : 12;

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

    properties.forEach(property => {
      const config = categoryConfig[property.category] || { bg: '#144234', label: 'Prop' };

      // Clean SVG pin icon
      const customIcon = L.divIcon({
        className: 'custom-property-pin',
        html: `
          <div style="
            background-color: ${config.bg};
            color: #ffffff;
            font-weight: 700;
            font-size: 11px;
            font-family: 'Plus Jakarta Sans', sans-serif;
            padding: 4px 8px;
            border-radius: 6px;
            box-shadow: 0 4px 10px rgba(0,0,0,0.25);
            display: inline-flex;
            align-items: center;
            gap: 4px;
            border: 2px solid #ffffff;
            white-space: nowrap;
            cursor: pointer;
          ">
            <span>${config.label}</span>
            <span style="opacity: 0.9; font-family: monospace;">₹${(property.rent / 1000).toFixed(0)}k</span>
          </div>
        `,
        iconSize: [60, 28],
        iconAnchor: [30, 14]
      });

      const marker = L.marker(property.coordinates, { icon: customIcon }).addTo(map);

      // Popup Content
      const resolvedImg = resolvePropertyImageUrl(property.imageUrl, property.category);
      const fallbackImg = CATEGORY_FALLBACK_IMAGES[property.category] || DEFAULT_FALLBACK_IMAGE;

      const popupHtml = `
        <div style="font-family: 'Plus Jakarta Sans', sans-serif; min-width: 240px; max-width: 280px; padding: 12px;">
          <div style="position: relative; width: 100%; height: 110px; border-radius: 8px; overflow: hidden; margin-bottom: 8px; background: #e2e8f0;">
            <img src="${resolvedImg}" alt="${property.name}" style="width: 100%; height: 100%; object-fit: cover;" onerror="if(this.src.indexOf('${fallbackImg}')===-1){this.src='${fallbackImg}';}else{this.src='${DEFAULT_FALLBACK_IMAGE}';}"/>
          </div>
          <div style="font-size: 10px; color: #144234; font-weight: 600; text-transform: uppercase;">
            ${property.category} · ${property.locality}
          </div>
          <div style="font-size: 13px; font-weight: 700; color: #0f172a; margin: 2px 0 6px 0; line-height: 1.3;">
            ${property.name}
          </div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px;">
            <span style="font-size: 14px; font-weight: 700; color: #144234; font-family: monospace;">
              ₹${property.rent.toLocaleString('en-IN')}<span style="font-size: 11px; font-weight: normal; color: #64748b;">/mo</span>
            </span>
            <span style="font-size: 11px; color: #475569; font-weight: 600;">
              Score: ${property.communityScore}/100
            </span>
          </div>
          <div style="font-size: 11px; color: #64748b; margin-bottom: 10px;">
            ${property.distance} km from ${property.nearestHub}
          </div>
          <button 
            id="map-popup-btn-${property.id}"
            style="
              width: 100%;
              padding: 6px 12px;
              background-color: #144234;
              color: white;
              font-size: 11px;
              font-weight: 600;
              border: none;
              border-radius: 6px;
              cursor: pointer;
            "
          >
            View Complete Details
          </button>
        </div>
      `;

      marker.bindPopup(popupHtml);

      // Event listener for popup action
      marker.on('popupopen', () => {
        const btn = document.getElementById(`map-popup-btn-${property.id}`);
        if (btn) {
          btn.onclick = () => {
            onSelectProperty(property);
          };
        }
      });

      markersRef.current[property.id] = marker;
    });

    // Auto-fit bounds if we have properties and no specific one selected
    if (properties.length > 0 && !selectedProperty && map) {
      const group = L.featureGroup(Object.values(markersRef.current));
      map.fitBounds(group.getBounds().pad(0.1));
    }
  }, [properties, onSelectProperty, selectedProperty]);

  // React to selectedProperty changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedProperty) return;

    map.flyTo(selectedProperty.coordinates, 14, {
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
          * Illustrative sample coordinates (Bengaluru Urban)
        </div>
      </div>
    </div>
  );
};
