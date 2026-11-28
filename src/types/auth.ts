/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'user' | 'owner' | 'admin';

export type UserPersona =
  | 'Student'
  | 'Working Professional'
  | 'Family'
  | 'Startup / Business';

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
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface AuthResponse {
  user: UserProfile;
  sessionToken?: string;
}
