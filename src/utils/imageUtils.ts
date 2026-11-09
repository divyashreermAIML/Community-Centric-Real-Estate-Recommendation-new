/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { PropertyCategory } from '../types/property';

export const DEFAULT_FALLBACK_IMAGE = '/images/fallback_property.svg';

export const CATEGORY_FALLBACK_IMAGES: Record<PropertyCategory | string, string> = {
  'Student PG': '/images/bengaluru_student_pg_1794064061182.jpg',
  'Residential': '/images/bengaluru_residential_apt_1794064061625.jpg',
  'Commercial': '/images/bengaluru_commercial_office_1794064061447.jpg'
};

/**
 * Normalizes any image URL to ensure compatibility across development and
 * published production builds.
 * Converts development `/src/assets/images/*` paths into public `/images/*` paths,
 * trims whitespace, and supplies category-specific fallbacks for empty values.
 */
export const resolvePropertyImageUrl = (
  rawUrl?: string | null,
  category?: PropertyCategory | string
): string => {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    if (category && CATEGORY_FALLBACK_IMAGES[category]) {
      return CATEGORY_FALLBACK_IMAGES[category];
    }
    return DEFAULT_FALLBACK_IMAGE;
  }

  const trimmed = rawUrl.trim();

  // Normalize legacy or dev path pointing to src/assets/images
  if (trimmed.startsWith('/src/assets/images/')) {
    return trimmed.replace('/src/assets/images/', '/images/');
  }
  if (trimmed.startsWith('src/assets/images/')) {
    return trimmed.replace('src/assets/images/', '/images/');
  }
  if (trimmed.startsWith('./src/assets/images/')) {
    return trimmed.replace('./src/assets/images/', '/images/');
  }

  return trimmed;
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
