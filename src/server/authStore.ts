/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  UserProfile,
  UserRole,
  UserPersona,
  RegisterPayload,
  UpdateProfilePayload,
} from '../types/auth.ts';
import { checkSupabaseReady, getSupabaseAdmin } from './supabaseClient.ts';
import { resolveWritableDataDir } from './dataDir.ts';

export interface StoredUserRecord extends UserProfile {
  passwordHash: string;
}

interface SessionTokenPayload {
  sub: string;
  role: UserRole;
  sid?: string;
  iat: number;
  exp: number;
}

interface SupabaseUserRow {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  phone: string | null;
  persona: UserPersona;
  preferred_locality: string;
  organization_or_college: string | null;
  bio: string | null;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
}

export const SHORT_LIVED_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours for sessionStorage iframe fallback

function getUsersFilePath(): string | null {
  const dir = resolveWritableDataDir();
  return dir ? path.join(dir, 'users.json') : null;
}

let cachedSessionSecret: string | null = null;

/**
 * Resolves the secret used to sign express-session cookies & Bearer tokens.
 * Order:
 *  1. process.env.SESSION_SECRET (recommended for production Cloud Run)
 *  2. Deterministic HMAC-SHA256 subkey derived from SUPABASE_SECRET_KEY (consistent across Cloud Run instances)
 *  3. Persisted session.key inside writable data dir (local dev)
 *  4. Non-crashing in-memory CSPRNG fallback
 */
export function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (cachedSessionSecret) {
    return cachedSessionSecret;
  }

  const supabaseSecret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (supabaseSecret && supabaseSecret.length >= 16) {
    cachedSessionSecret = crypto
      .createHmac('sha256', 'creds-session-signing-v1')
      .update(supabaseSecret)
      .digest('hex');
    return cachedSessionSecret;
  }

  const dir = resolveWritableDataDir();
  if (dir) {
    const keyFile = path.join(dir, 'session.key');
    try {
      if (fs.existsSync(keyFile)) {
        const existing = fs.readFileSync(keyFile, 'utf8').trim();
        if (existing.length >= 32) {
          cachedSessionSecret = existing;
          return cachedSessionSecret;
        }
      }
      const generated = crypto.randomBytes(48).toString('hex');
      fs.writeFileSync(keyFile, generated, { mode: 0o600 });
      cachedSessionSecret = generated;
      return cachedSessionSecret;
    } catch {
      // Fall through cleanly if filesystem permission fails
    }
  }

  console.warn(
    '[Auth] SESSION_SECRET not set and data dir unavailable; using ephemeral in-memory session secret.'
  );
  cachedSessionSecret = crypto.randomBytes(48).toString('hex');
  return cachedSessionSecret;
}

// --- Password Hashing (OWASP-recommended scrypt with per-user CSPRNG salt) ---

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `${salt}:${derivedKey.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;

  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  try {
    const derivedKey = crypto.scryptSync(password, salt, 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derivedKey.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derivedKey, originalBuf);
  } catch {
    return false;
  }
}

// --- HMAC-SHA256 Signed Short-Lived Session Tokens (Iframe sessionStorage fallback) ---

export function signSessionToken(
  user: UserProfile,
  sessionId?: string,
  ttlMs: number = SHORT_LIVED_TOKEN_TTL_MS
): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    sub: user.id,
    role: user.role,
    ...(sessionId ? { sid: sessionId } : {}),
    iat: now,
    exp: now + ttlMs,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionTokenPayload;

    if (!decoded.sub || typeof decoded.exp !== 'number') return null;
    if (Date.now() > decoded.exp) return null;

    return decoded;
  } catch {
    return null;
  }
}

// --- Mapping Helpers ---

function mapSupabaseRowToStoredUser(row: SupabaseUserRow): StoredUserRecord {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    phone: row.phone || '',
    persona: row.persona,
    preferredLocality: row.preferred_locality,
    organizationOrCollege: row.organization_or_college || '',
    bio: row.bio || '',
    isVerified: Boolean(row.is_verified),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    passwordHash: row.password_hash,
  };
}

export function toPublicUserProfile(record: StoredUserRecord): UserProfile {
  const { passwordHash: _ignored, ...publicProfile } = record;
  return publicProfile;
}

// --- Local Phase 1 JSON Repository (Used as fallback before Supabase schema is applied) ---

const inMemoryFallbackUsers: StoredUserRecord[] = [];

export function readLegacyUsersFile(): StoredUserRecord[] {
  const usersFile = getUsersFilePath();
  if (!usersFile) return inMemoryFallbackUsers;
  if (!fs.existsSync(usersFile)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(usersFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLegacyUsersFile(users: StoredUserRecord[]): void {
  const usersFile = getUsersFilePath();
  if (!usersFile) {
    inMemoryFallbackUsers.splice(0, inMemoryFallbackUsers.length, ...users);
    return;
  }
  const tempFile = `${usersFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(tempFile, usersFile);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

export function validateEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function useSupabaseUsers(): Promise<boolean> {
  const status = await checkSupabaseReady();
  return status.configured && status.schemaReady;
}

// --- Repository Operations (Supabase PostgreSQL primary, .data/users.json fallback) ---

export async function findUserByEmail(email: string): Promise<StoredUserRecord | null> {
  const normalized = email.trim().toLowerCase();

  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client
        .from('users')
        .select('*')
        .eq('email', normalized)
        .maybeSingle();

      if (error) {
        console.error('Supabase findUserByEmail error:', error.message);
        throw new Error('Database error while looking up account.');
      }
      return data ? mapSupabaseRowToStoredUser(data as SupabaseUserRow) : null;
    }
  }

  const users = readLegacyUsersFile();
  return users.find((u) => u.email.toLowerCase() === normalized) || null;
}

export async function findUserById(id: string): Promise<StoredUserRecord | null> {
  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client
        .from('users')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        console.error('Supabase findUserById error:', error.message);
        return null;
      }
      return data ? mapSupabaseRowToStoredUser(data as SupabaseUserRow) : null;
    }
  }

  const users = readLegacyUsersFile();
  return users.find((u) => u.id === id) || null;
}

export async function listAllUsers(): Promise<UserProfile[]> {
  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client
        .from('users')
        .select(
          'id, full_name, email, role, phone, persona, preferred_locality, organization_or_college, bio, is_verified, created_at, updated_at'
        )
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Supabase listAllUsers error:', error.message);
        throw new Error('Failed to load user directory.');
      }

      return (data || []).map((row: any) => ({
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        role: row.role,
        phone: row.phone || '',
        persona: row.persona,
        preferredLocality: row.preferred_locality,
        organizationOrCollege: row.organization_or_college || '',
        bio: row.bio || '',
        isVerified: Boolean(row.is_verified),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    }
  }

  return readLegacyUsersFile().map(toPublicUserProfile);
}

export async function registerUser(payload: RegisterPayload): Promise<{
  user?: UserProfile;
  error?: string;
  status?: number;
}> {
  const fullName = payload.fullName?.trim() || '';
  const email = payload.email?.trim().toLowerCase() || '';
  const password = payload.password || '';
  const requestedRole = payload.role || 'user';

  if (fullName.length < 2 || fullName.length > 80) {
    return { error: 'Full name must be between 2 and 80 characters.', status: 400 };
  }

  if (!validateEmailFormat(email)) {
    return { error: 'Please provide a valid email address.', status: 400 };
  }

  const pwdError = validatePasswordStrength(password);
  if (pwdError) {
    return { error: pwdError, status: 400 };
  }

  // Enforce strict role security on public registration
  let assignedRole: UserRole = 'user';
  if (requestedRole === 'owner') {
    assignedRole = 'owner';
  } else if (requestedRole === 'admin') {
    const configuredInvite = process.env.ADMIN_INVITE_CODE?.trim();
    const bootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();

    const matchesBootstrapEmail = Boolean(bootstrapEmail && bootstrapEmail === email);
    const matchesInviteCode = Boolean(
      configuredInvite &&
        payload.adminInviteCode &&
        payload.adminInviteCode.trim().length === configuredInvite.length &&
        crypto.timingSafeEqual(
          Buffer.from(payload.adminInviteCode.trim()),
          Buffer.from(configuredInvite)
        )
    );

    if (!matchesBootstrapEmail && !matchesInviteCode) {
      return {
        error:
          'Admin registration requires a valid server-configured ADMIN_INVITE_CODE.',
        status: 403,
      };
    }
    assignedRole = 'admin';
  }

  const validPersonas: UserPersona[] = [
    'Student',
    'Working Professional',
    'Family',
    'Startup / Business',
  ];
  const persona: UserPersona =
    payload.persona && validPersonas.includes(payload.persona)
      ? payload.persona
      : 'Student';

  const now = new Date().toISOString();
  const newId = `USR-${crypto.randomUUID()}`;
  const passwordHash = hashPassword(password);

  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return { error: 'An account with this email already exists.', status: 409 };
    }

    const { data, error } = await client
      .from('users')
      .insert({
        id: newId,
        full_name: fullName,
        email,
        password_hash: passwordHash,
        role: assignedRole,
        phone: payload.phone?.trim() || '',
        persona,
        preferred_locality: payload.preferredLocality?.trim() || 'All Localities',
        organization_or_college: payload.organizationOrCollege?.trim() || '',
        bio: '',
        is_verified: assignedRole === 'admin',
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        return { error: 'An account with this email already exists.', status: 409 };
      }
      console.error('Supabase registerUser error:', error.message);
      return { error: 'Failed to create account in database.', status: 500 };
    }

    if (assignedRole === 'owner') {
      await client.from('owner_profiles').upsert(
        {
          user_id: newId,
          agency_name: payload.organizationOrCollege?.trim() || '',
          verification_status: 'Pending Audit',
        },
        { onConflict: 'user_id', ignoreDuplicates: true }
      );
    }

    return {
      user: toPublicUserProfile(mapSupabaseRowToStoredUser(data as SupabaseUserRow)),
      status: 201,
    };
  }

  const users = readLegacyUsersFile();
  if (users.some((u) => u.email.toLowerCase() === email)) {
    return { error: 'An account with this email already exists.', status: 409 };
  }

  const newRecord: StoredUserRecord = {
    id: newId,
    fullName,
    email,
    role: assignedRole,
    phone: payload.phone?.trim() || '',
    persona,
    preferredLocality: payload.preferredLocality?.trim() || 'All Localities',
    organizationOrCollege: payload.organizationOrCollege?.trim() || '',
    bio: '',
    isVerified: assignedRole === 'admin',
    createdAt: now,
    updatedAt: now,
    passwordHash,
  };

  users.push(newRecord);
  writeLegacyUsersFile(users);

  return { user: toPublicUserProfile(newRecord), status: 201 };
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<{ user?: UserProfile; error?: string; status?: number }> {
  const normalizedEmail = email?.trim().toLowerCase() || '';
  if (!normalizedEmail || !password) {
    return { error: 'Email and password are required.', status: 400 };
  }

  try {
    const record = await findUserByEmail(normalizedEmail);
    if (!record || !verifyPassword(password, record.passwordHash)) {
      return { error: 'Invalid email or password.', status: 401 };
    }

    return { user: toPublicUserProfile(record), status: 200 };
  } catch (err: any) {
    return { error: err?.message || 'Authentication failed.', status: 500 };
  }
}

export async function updateUserProfile(
  userId: string,
  updates: UpdateProfilePayload
): Promise<{ user?: UserProfile; error?: string; status?: number }> {
  // Explicitly reject any attempt to supply role or verification fields in profile update
  const rawUpdates = updates as unknown as Record<string, unknown>;
  if ('role' in rawUpdates || 'isVerified' in rawUpdates || 'is_verified' in rawUpdates) {
    return {
      error: 'Role and verification fields cannot be modified from user profile updates.',
      status: 403,
    };
  }

  const fullName = updates.fullName?.trim() || '';
  if (fullName.length < 2 || fullName.length > 80) {
    return { error: 'Full name must be between 2 and 80 characters.', status: 400 };
  }

  const validPersonas: UserPersona[] = [
    'Student',
    'Working Professional',
    'Family',
    'Startup / Business',
  ];
  if (updates.persona && !validPersonas.includes(updates.persona)) {
    return { error: 'Invalid persona preference specified.', status: 400 };
  }

  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const existing = await findUserById(userId);
    if (!existing) {
      return { error: 'User account not found.', status: 404 };
    }

    const { data, error } = await client
      .from('users')
      .update({
        full_name: fullName,
        phone: updates.phone?.trim() ?? existing.phone,
        persona: updates.persona || existing.persona,
        preferred_locality: updates.preferredLocality?.trim() || existing.preferredLocality,
        organization_or_college:
          updates.organizationOrCollege?.trim() ?? existing.organizationOrCollege,
        bio: updates.bio?.trim().slice(0, 300) ?? existing.bio,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase updateUserProfile error:', error?.message);
      return { error: 'Failed to update profile.', status: 500 };
    }

    return {
      user: toPublicUserProfile(mapSupabaseRowToStoredUser(data as SupabaseUserRow)),
      status: 200,
    };
  }

  const users = readLegacyUsersFile();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { error: 'User account not found.', status: 404 };
  }

  const existing = users[idx];
  const updated: StoredUserRecord = {
    ...existing,
    fullName,
    phone: updates.phone?.trim() ?? existing.phone,
    persona: updates.persona || existing.persona,
    preferredLocality: updates.preferredLocality?.trim() || existing.preferredLocality,
    organizationOrCollege:
      updates.organizationOrCollege?.trim() ?? existing.organizationOrCollege,
    bio: updates.bio?.trim().slice(0, 300) ?? existing.bio,
    updatedAt: new Date().toISOString(),
  };

  users[idx] = updated;
  writeLegacyUsersFile(users);

  return { user: toPublicUserProfile(updated), status: 200 };
}

export async function changeUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<{ success?: boolean; error?: string; status?: number }> {
  const pwdError = validatePasswordStrength(newPassword);
  if (pwdError) {
    return { error: pwdError, status: 400 };
  }

  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const existing = await findUserById(userId);
    if (!existing) {
      return { error: 'User account not found.', status: 404 };
    }

    if (!verifyPassword(currentPassword, existing.passwordHash)) {
      return { error: 'Current password is incorrect.', status: 401 };
    }

    const { error } = await client
      .from('users')
      .update({
        password_hash: hashPassword(newPassword),
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) {
      console.error('Supabase changeUserPassword error:', error.message);
      return { error: 'Failed to update password.', status: 500 };
    }

    return { success: true, status: 200 };
  }

  const users = readLegacyUsersFile();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { error: 'User account not found.', status: 404 };
  }

  if (!verifyPassword(currentPassword, users[idx].passwordHash)) {
    return { error: 'Current password is incorrect.', status: 401 };
  }

  users[idx] = {
    ...users[idx],
    passwordHash: hashPassword(newPassword),
    updatedAt: new Date().toISOString(),
  };

  writeLegacyUsersFile(users);
  return { success: true, status: 200 };
}

export async function adminUpdateUserRole(
  actingAdminId: string,
  targetUserId: string,
  role: UserRole,
  isVerified?: boolean
): Promise<{ user?: UserProfile; error?: string; status?: number }> {
  const validRoles: UserRole[] = ['user', 'owner', 'admin'];
  if (!validRoles.includes(role)) {
    return { error: 'Invalid role specified.', status: 400 };
  }

  // Prevent users/admins from modifying their own role
  if (actingAdminId === targetUserId) {
    return { error: 'You cannot modify your own role.', status: 403 };
  }

  if (await useSupabaseUsers()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const existing = await findUserById(targetUserId);
    if (!existing) {
      return { error: 'Target user not found.', status: 404 };
    }

    const { data, error } = await client
      .from('users')
      .update({
        role,
        is_verified: typeof isVerified === 'boolean' ? isVerified : existing.isVerified,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId)
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase adminUpdateUserRole error:', error?.message);
      return { error: 'Failed to update user role.', status: 500 };
    }

    if (role === 'owner') {
      await client.from('owner_profiles').upsert(
        {
          user_id: targetUserId,
          agency_name: existing.organizationOrCollege || '',
          verification_status: 'Pending Audit',
        },
        { onConflict: 'user_id', ignoreDuplicates: true }
      );
    }

    return {
      user: toPublicUserProfile(mapSupabaseRowToStoredUser(data as SupabaseUserRow)),
      status: 200,
    };
  }

  const users = readLegacyUsersFile();
  const idx = users.findIndex((u) => u.id === targetUserId);
  if (idx === -1) {
    return { error: 'Target user not found.', status: 404 };
  }

  users[idx] = {
    ...users[idx],
    role,
    isVerified: typeof isVerified === 'boolean' ? isVerified : users[idx].isVerified,
    updatedAt: new Date().toISOString(),
  };

  writeLegacyUsersFile(users);
  return { user: toPublicUserProfile(users[idx]), status: 200 };
}
