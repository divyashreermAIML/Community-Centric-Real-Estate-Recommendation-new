/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { RecommendationPreferences } from './property.ts';

export type UserRole = 'user' | 'owner' | 'admin';

export type UserPersona =
  | 'Student'
  | 'Working Professional'
  | 'Family'
  | 'Startup / Business';

export type DecisionPurpose = 'Buy' | 'Rent' | 'Invest' | 'Commercial Lease';

export type ProviderAccountType =
  | 'Individual Owner'
  | 'Landlord'
  | 'Real-Estate Agent / Broker'
  | 'Builder / Developer'
  | 'PG & Co-Living Operator';

export interface SeekerOnboardingPreferences {
  completed: boolean;
  skipped?: boolean;
  selectedCategories: string[];
  selectedPurposes: DecisionPurpose[];
  minBudget: number;
  maxBudget: number;
  preferredLocalities: string[];
  preferredBhk: 'Any' | '1 BHK' | '2 BHK' | '3 BHK' | '3+ BHK';
  preferredFurnishing: 'Any' | 'Furnished' | 'Semi-Furnished' | 'Unfurnished';
  preferredAmenities: string[];
  commutePreference: 'Metro Priority' | 'Walkable / Short Commute' | 'Flexible';
  updatedAt?: string;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  phone?: string;
  persona: UserPersona;
  preferredLocality: string;
  organizationOrCollege?: string;
  bio?: string;
  isVerified: boolean;
  createdAt: string;
  updatedAt: string;
  onboardingPreferences?: SeekerOnboardingPreferences;
  recommendationPreferences?: RecommendationPreferences;
  savedPropertyIds?: string[];
  providerAccountType?: ProviderAccountType;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  role: 'user' | 'owner' | 'admin';
  persona?: UserPersona;
  preferredLocality?: string;
  phone?: string;
  organizationOrCollege?: string;
  adminInviteCode?: string;
  providerAccountType?: ProviderAccountType;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface UpdateProfilePayload {
  fullName: string;
  phone?: string;
  persona: UserPersona;
  preferredLocality: string;
  organizationOrCollege?: string;
  bio?: string;
  providerAccountType?: ProviderAccountType;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface AuthResponse {
  user: UserProfile;
  sessionToken?: string;
}
