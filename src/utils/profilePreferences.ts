/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { UserPersona, UserProfile } from '../types/auth.ts';
import type { RecommendationPreferences } from '../types/property.ts';

export function derivePreferencesFromPersona(
  persona: UserPersona,
  preferredLocality: string,
  base: RecommendationPreferences
): RecommendationPreferences {
  const targetLocality = preferredLocality?.trim() || 'All Localities';

  if (persona === 'Student') {
    return {
      ...base,
      userType: 'Student',
      preferredCategory: 'Student PG',
      targetLocality,
      minBudget: 5000,
      maxBudget: 16000,
      maxDistanceKm: 2.5,
      requiredAmenities: ['High-Speed WiFi', 'Food / 3 Meals Included', 'Power Backup'],
      requiresMetro: false,
      preferredBhk: 'Any',
      preferredFurnishing: 'Any',
    };
  }

  if (persona === 'Working Professional') {
    return {
      ...base,
      userType: 'Working Professional',
      preferredCategory: 'Residential',
      targetLocality,
      minBudget: 15000,
      maxBudget: 60000,
      maxDistanceKm: 3.0,
      requiredAmenities: [
        'High-Speed WiFi',
        'Power Backup',
        'Air Conditioning',
        'Covered Parking',
      ],
      requiresMetro: true,
      preferredBhk: base.preferredBhk || 'Any',
      preferredFurnishing: base.preferredFurnishing || 'Any',
    };
  }

  if (persona === 'Family') {
    return {
      ...base,
      userType: 'Family',
      preferredCategory: 'Residential',
      targetLocality,
      minBudget: 20000,
      maxBudget: 75000,
      maxDistanceKm: 4.0,
      requiredAmenities: [
        'Power Backup',
        '24/7 Security & CCTV',
        'Covered Parking',
        'Elevator',
        'Gym Access',
      ],
      requiresMetro: true,
      preferredBhk: base.preferredBhk || 'Any',
      preferredFurnishing: base.preferredFurnishing || 'Any',
    };
  }

  return {
    ...base,
    userType: 'Startup / Business',
    preferredCategory: 'Commercial',
    targetLocality,
    minBudget: 60000,
    maxBudget: 180000,
    maxDistanceKm: 3.0,
    requiredAmenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      'Conference Rooms',
      'Elevator',
    ],
    requiresMetro: true,
    preferredBhk: 'Any',
    preferredFurnishing: 'Any',
  };
}

export function derivePreferencesFromUser(
  user: Pick<UserProfile, 'persona' | 'preferredLocality'>,
  base: RecommendationPreferences
): RecommendationPreferences {
  return derivePreferencesFromPersona(user.persona, user.preferredLocality, base);
}
