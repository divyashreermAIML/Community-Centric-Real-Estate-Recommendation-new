/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  MarketplaceCategory,
  Property,
  TransactionType,
  VirtualTourScene,
} from '../types/property.ts';

export const MARKETPLACE_CATEGORIES: MarketplaceCategory[] = [
  'Residential Apartments',
  'Independent Houses & Villas',
  'PG & Co-Living',
  'Commercial Office Spaces',
  'Shops & Retail Spaces',
  'Plots & Land',
  'Industrial Properties',
];

export const DEFAULT_TOUR_SCENES_BY_CATEGORY: Record<MarketplaceCategory, VirtualTourScene[]> = {
  'Residential Apartments': [
    {
      id: 'apt-living',
      title: 'Living & Balcony Panorama (Sample)',
      caption: 'Interactive 360° demonstration interior — sample media',
      imageUrl: '/images/tours/tour_apartment_living.jpg',
      isPanorama: true,
      defaultYaw: 0,
    },
    {
      id: 'apt-exterior',
      title: 'Residential Complex View (Sample)',
      caption: 'Representative architectural facade — sample media',
      imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
      isPanorama: false,
    },
  ],
  'Independent Houses & Villas': [
    {
      id: 'villa-courtyard',
      title: 'Courtyard & Garden Porch Panorama (Sample)',
      caption: 'Interactive 360° demonstration villa view — sample media',
      imageUrl: '/images/tours/tour_villa_courtyard.jpg',
      isPanorama: true,
      defaultYaw: 15,
    },
    {
      id: 'villa-living',
      title: 'Open Living Lounge Panorama (Sample)',
      caption: 'Sample residential showcase interior',
      imageUrl: '/images/tours/tour_apartment_living.jpg',
      isPanorama: true,
      defaultYaw: -20,
    },
  ],
  'PG & Co-Living': [
    {
      id: 'pg-suite',
      title: 'Student Studio & Study Desk Panorama (Sample)',
      caption: 'Interactive 360° demonstration PG interior — sample media',
      imageUrl: '/images/tours/tour_coliving_studio.jpg',
      isPanorama: true,
      defaultYaw: 0,
    },
    {
      id: 'pg-building',
      title: 'Student Hostel Exterior (Sample)',
      caption: 'Representative student PG accommodation photo',
      imageUrl: '/images/bengaluru_student_pg_1794064061182.jpg',
      isPanorama: false,
    },
  ],
  'Commercial Office Spaces': [
    {
      id: 'comm-floor',
      title: 'Open Workstations & Meeting Suite Panorama (Sample)',
      caption: 'Interactive 360° demonstration commercial floor — sample media',
      imageUrl: '/images/tours/tour_commercial_office.jpg',
      isPanorama: true,
      defaultYaw: 0,
    },
    {
      id: 'comm-facade',
      title: 'Business Park Exterior (Sample)',
      caption: 'Representative Bengaluru commercial tower photo',
      imageUrl: '/images/bengaluru_commercial_office_1794064061447.jpg',
      isPanorama: false,
    },
  ],
  'Shops & Retail Spaces': [
    {
      id: 'retail-exterior',
      title: 'High-Street Retail Shopfront (Sample)',
      caption: 'Illustrative Property Image — not an actual listing photograph',
      imageUrl: '/images/bengaluru_retail_shopfront.jpg',
      isPanorama: false,
    },
    {
      id: 'retail-interior',
      title: 'High-Street Studio & Display Floor (Sample)',
      caption: 'Interactive 360° demonstration retail layout — sample media',
      imageUrl: '/images/tours/tour_commercial_office.jpg',
      isPanorama: true,
      defaultYaw: 25,
    },
  ],
  'Plots & Land': [
    {
      id: 'plot-avenue',
      title: 'Plotted Development Avenue View (Sample)',
      caption: 'Illustrative Property Image — not an actual listing photograph',
      imageUrl: '/images/bengaluru_plotted_land.jpg',
      isPanorama: false,
    },
  ],
  'Industrial Properties': [
    {
      id: 'ind-exterior',
      title: 'Industrial Warehouse & Loading Bay (Sample)',
      caption: 'Illustrative Property Image — not an actual listing photograph',
      imageUrl: '/images/bengaluru_industrial_warehouse.jpg',
      isPanorama: false,
    },
  ],
};

export function resolveTransactionType(property: Property): TransactionType {
  if (property.specs?.transactionType === 'Buy') {
    return 'Buy';
  }
  return 'Rent';
}

export function resolveMarketplaceCategory(property: Property): MarketplaceCategory {
  const explicit = property.specs?.marketplaceCategory;
  if (explicit && MARKETPLACE_CATEGORIES.includes(explicit)) {
    return explicit;
  }

  const occ = `${property.specs?.occupancyOrType || ''} ${property.name || ''}`.toLowerCase();
  if (/\b(plot|land|site|acre)\b/i.test(occ)) {
    return 'Plots & Land';
  }
  if (/\b(industrial|warehouse|logistics|factory|shed|peenya)\b/i.test(occ)) {
    return 'Industrial Properties';
  }
  if (/\b(shop|retail|showroom|storefront|shopfront)\b/i.test(occ)) {
    return 'Shops & Retail Spaces';
  }
  if (property.category === 'Student PG') {
    return 'PG & Co-Living';
  }
  if (property.category === 'Commercial') {
    return 'Commercial Office Spaces';
  }
  if (/\b(villa|independent house|duplex|courtyard house|bungalow)\b/i.test(occ)) {
    return 'Independent Houses & Villas';
  }
  return 'Residential Apartments';
}

export function formatInrCompact(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'N/A';
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(1)} L`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getDisplayPriceInfo(property: Property): {
  transactionType: TransactionType;
  amount: number;
  formattedPrimary: string;
  formattedFull: string;
  unitLabel: string;
  pricePerSqFt: number | null;
  pricePerSqFtLabel: string;
} {
  const transactionType = resolveTransactionType(property);
  const salePrice = Number(property.specs?.salePriceInr || 0);
  const areaSqFt = Number(property.specs?.areaSqFt || 0);

  if (transactionType === 'Buy' && salePrice > 0) {
    const computedPpsf =
      Number(property.specs?.pricePerSqFt) > 0
        ? Math.round(Number(property.specs?.pricePerSqFt))
        : areaSqFt > 0
          ? Math.round(salePrice / areaSqFt)
          : null;

    return {
      transactionType: 'Buy',
      amount: salePrice,
      formattedPrimary: formatInrCompact(salePrice),
      formattedFull: `₹${Math.round(salePrice).toLocaleString('en-IN')}`,
      unitLabel: 'Asking Price',
      pricePerSqFt: computedPpsf,
      pricePerSqFtLabel: computedPpsf ? `₹${computedPpsf.toLocaleString('en-IN')}/sq.ft` : 'N/A',
    };
  }

  const rent = Number(property.rent || 0);
  const rentPpsf = areaSqFt > 0 && rent > 0 ? Math.round(rent / areaSqFt) : null;
  return {
    transactionType: 'Rent',
    amount: rent,
    formattedPrimary: `₹${Math.round(rent).toLocaleString('en-IN')}`,
    formattedFull: `₹${Math.round(rent).toLocaleString('en-IN')}/month`,
    unitLabel: '/month',
    pricePerSqFt: rentPpsf,
    pricePerSqFtLabel: rentPpsf ? `₹${rentPpsf.toLocaleString('en-IN')}/sq.ft/mo` : 'N/A',
  };
}

export function getEffectivePropertyAmount(property: Property): number {
  const tx = resolveTransactionType(property);
  if (tx === 'Buy' && Number(property.specs?.salePriceInr) > 0) {
    return Number(property.specs!.salePriceInr);
  }
  return Number(property.rent || 0);
}

export function getPropertyVirtualTour(property: Property): {
  hasPanorama: boolean;
  isSampleMedia: boolean;
  label: string;
  scenes: VirtualTourScene[];
} {
  const explicit = property.specs?.virtualTour;
  if (explicit && Array.isArray(explicit.scenes) && explicit.scenes.length > 0) {
    return {
      hasPanorama: Boolean(explicit.hasPanorama || explicit.scenes.some((s) => s.isPanorama)),
      isSampleMedia: property.isSample ? true : Boolean(explicit.isSampleMedia),
      label: property.isSample
        ? 'Demonstration Tour (Sample Media)'
        : explicit.isSampleMedia
          ? 'Demonstration Tour (Sample Media)'
          : explicit.label || 'Owner-Submitted Media (Unverified)',
      scenes: explicit.scenes,
    };
  }

  const mktCategory = resolveMarketplaceCategory(property);
  const fallbackScenes = DEFAULT_TOUR_SCENES_BY_CATEGORY[mktCategory] || [];
  const customGallery = (property.specs?.galleryImages || []).filter(Boolean);

  if (!property.isSample && customGallery.length > 0) {
    return {
      hasPanorama: false,
      isSampleMedia: false,
      label: 'Owner-Submitted Photo Gallery (Unverified)',
      scenes: customGallery.map((url, idx) => ({
        id: `${property.id}-img-${idx}`,
        title: `Property Photo ${idx + 1}`,
        caption: 'Owner-submitted listing photo',
        imageUrl: url,
        isPanorama: false,
      })),
    };
  }

  return {
    hasPanorama: property.isSample ? fallbackScenes.some((s) => s.isPanorama) : false,
    isSampleMedia: true,
    label: 'Demonstration Tour (Sample Media)',
    scenes: fallbackScenes,
  };
}
