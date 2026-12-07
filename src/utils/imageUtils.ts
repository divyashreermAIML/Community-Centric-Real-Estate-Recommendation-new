/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PropertyCategory } from '../types/property.ts';

export const DEFAULT_FALLBACK_IMAGE = '/images/fallback_property.svg';

export const CATEGORY_FALLBACK_IMAGES: Record<PropertyCategory | string, string> = {
  'Student PG': '/images/bengaluru_student_pg_1794064061182.jpg',
  'Residential': '/images/bengaluru_residential_apt_1794064061625.jpg',
  'Commercial': '/images/bengaluru_commercial_office_1794064061447.jpg'
};

export const MARKETPLACE_CATEGORY_FALLBACK_IMAGES: Record<string, string> = {
  'Residential Apartments': '/images/bengaluru_residential_apt_1794064061625.jpg',
  'Independent Houses & Villas': '/images/tours/tour_villa_courtyard.jpg',
  'PG & Co-Living': '/images/bengaluru_student_pg_1794064061182.jpg',
  'Commercial Office Spaces': '/images/bengaluru_commercial_office_1794064061447.jpg',
  'Shops & Retail Spaces': '/images/bengaluru_retail_shopfront.jpg',
  'Plots & Land': '/images/bengaluru_plotted_land.jpg',
  'Industrial Properties': '/images/bengaluru_industrial_warehouse.jpg',
};

/**
 * Allows only safe relative local `/images/...` paths (normalizing dev `/src/assets/images/` aliases)
 * and valid `http://` or `https://` URLs. Rejects `javascript:`, `data:`, protocol-relative `//`,
 * credentials, or path traversal sequences.
 */
export const sanitizeSafeImageUrl = (rawUrl?: string | null): string | undefined => {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  let trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('/src/assets/images/')) {
    trimmed = trimmed.replace('/src/assets/images/', '/images/');
  } else if (trimmed.startsWith('src/assets/images/')) {
    trimmed = trimmed.replace('src/assets/images/', '/images/');
  } else if (trimmed.startsWith('./src/assets/images/')) {
    trimmed = trimmed.replace('./src/assets/images/', '/images/');
  }

  if (trimmed.startsWith('/images/')) {
    if (trimmed.includes('..') || /[\r\n\0]/.test(trimmed)) {
      return undefined;
    }
    return trimmed;
  }

  if (trimmed.startsWith('//') || trimmed.startsWith('/')) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    if (parsed.username || parsed.password) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
};

/**
 * Normalizes any image URL to ensure compatibility across development and
 * published production builds while blocking unsafe URL schemes.
 */
export const resolvePropertyImageUrl = (
  rawUrl?: string | null,
  category?: PropertyCategory | string
): string => {
  const safeUrl = sanitizeSafeImageUrl(rawUrl);
  if (!safeUrl) {
    if (category && CATEGORY_FALLBACK_IMAGES[category]) {
      return CATEGORY_FALLBACK_IMAGES[category];
    }
    return DEFAULT_FALLBACK_IMAGE;
  }

  return safeUrl;
};

/**
 * Robust onError image handler that cascades from primary image -> category fallback -> universal SVG fallback
 */
export const handleImageError = (
  e: React.SyntheticEvent<HTMLImageElement>,
  category?: PropertyCategory | string
) => {
  const target = e.currentTarget;
  const categoryFallback = (category && CATEGORY_FALLBACK_IMAGES[category]) || DEFAULT_FALLBACK_IMAGE;

  // Check if we already attempted the category fallback to prevent infinite loops
  const currentSrc = target.src || '';
  if (currentSrc.includes(categoryFallback) || currentSrc.endsWith(DEFAULT_FALLBACK_IMAGE)) {
    if (!currentSrc.endsWith(DEFAULT_FALLBACK_IMAGE)) {
      target.src = DEFAULT_FALLBACK_IMAGE;
    }
    return;
  }

  target.src = categoryFallback;
};
