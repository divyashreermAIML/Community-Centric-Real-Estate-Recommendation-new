/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminSignature = '';
let cachedPublicClient: SupabaseClient | null = null;
let cachedPublicSignature = '';
let lastSchemaCheck: {
  checkedAt: number;
  connected: boolean;
  ready: boolean;
  reason?: string;
} | null = null;

const SCHEMA_CACHE_TTL_MS = 10_000;

export interface SupabaseEnvStatus {
  hasUrl: boolean;
  hasPublishableKey: boolean;
  hasSecretKey: boolean;
  configured: boolean;
}

function cleanEnvSecret(raw?: string): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '');
}

/**
 * Normalizes SUPABASE_URL so accidental suffixes (e.g. `/rest/v1`, `/auth/v1`,
 * trailing slashes, or dashboard project URLs) resolve cleanly to the project API origin.
 */
export function normalizeSupabaseUrl(raw?: string): string {
  let cleaned = cleanEnvSecret(raw);
  if (!cleaned) return '';

  if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }

    const host = parsed.hostname.toLowerCase();
    if (host === 'supabase.com' || host === 'app.supabase.com') {
      const match = parsed.pathname.match(/\/(?:dashboard\/)?project\/([a-z0-9]{15,32})/i);
      if (match?.[1]) {
        return `https://${match[1]}.supabase.co`;
      }
    }

    if (
      host.endsWith('.supabase.co') ||
      host.endsWith('.supabase.in') ||
      host.endsWith('.supabase.red')
    ) {
      return parsed.origin;
    }

    const cleanPath = parsed.pathname.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function getSupabaseEnvStatus(): SupabaseEnvStatus {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const publishable = cleanEnvSecret(process.env.SUPABASE_PUBLISHABLE_KEY);
  const secret = cleanEnvSecret(process.env.SUPABASE_SECRET_KEY);

  return {
    hasUrl: Boolean(url && url.startsWith('https://')),
    hasPublishableKey: Boolean(publishable),
    hasSecretKey: Boolean(secret),
    configured: Boolean(url && url.startsWith('https://') && secret),
  };
}

/**
 * Server-only privileged Supabase client using SUPABASE_SECRET_KEY.
 * NOTE: Secret key bypasses Postgres RLS — all endpoints MUST enforce RBAC and ownership checks.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const secretKey = cleanEnvSecret(process.env.SUPABASE_SECRET_KEY);
  if (!url || !url.startsWith('https://') || !secretKey) return null;

  const sig = `${url}|${secretKey}`;
  if (!cachedAdminClient || cachedAdminSignature !== sig) {
    cachedAdminClient = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedAdminSignature = sig;
  }

  return cachedAdminClient;
}

/**
 * Publishable-key Supabase client (enforces Postgres Grants & RLS).
 * Used for verifying public RLS policies and read-only public checks.
 */
export function getSupabasePublic(): SupabaseClient | null {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const pubKey = cleanEnvSecret(process.env.SUPABASE_PUBLISHABLE_KEY);
  if (!url || !url.startsWith('https://') || !pubKey) return null;

  const sig = `${url}|${pubKey}`;
  if (!cachedPublicClient || cachedPublicSignature !== sig) {
    cachedPublicClient = createClient(url, pubKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedPublicSignature = sig;
  }

  return cachedPublicClient;
}

export function resetSupabaseSchemaCache(): void {
  lastSchemaCheck = null;
}

function classifySupabaseError(err: {
  message?: string;
  details?: string;
} | null | undefined): { isNetworkError: boolean; reason: string } {
  const msg = String(err?.message || '').trim();
  const details = String(err?.details || '').trim();
  const combined = `${msg} ${details}`;

  const networkCodeMatch = combined.match(
    /\b(ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR_[A-Z_]+)\b/
  );
  const looksLikeFetchError =
    /fetch failed|network|failed to fetch|socket hang up/i.test(combined) ||
    Boolean(networkCodeMatch);

  if (looksLikeFetchError) {
    const codeLabel = networkCodeMatch ? networkCodeMatch[1] : 'network unreachable';
    return {
      isNetworkError: true,
      reason: `Supabase API unreachable (${codeLabel}); verify SUPABASE_URL or project status in Supabase Dashboard.`,
    };
  }

  return {
    isNetworkError: false,
    reason: msg || 'Schema tables not found in Supabase.',
  };
}

/**
 * Checks live connectivity and whether Phase 2 tables exist in Supabase.
 * Uses GET queries (not HEAD) so 404/invalid path errors are properly detected.
 */
export async function checkSupabaseReady(forceRefresh = false): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  reason?: string;
}> {
  const envStatus = getSupabaseEnvStatus();
  if (!envStatus.configured) {
    return {
      configured: false,
      connected: false,
      schemaReady: false,
      reason: 'SUPABASE_URL or SUPABASE_SECRET_KEY is not present or invalid in runtime environment.',
    };
  }

  if (
    !forceRefresh &&
    lastSchemaCheck &&
    Date.now() - lastSchemaCheck.checkedAt < SCHEMA_CACHE_TTL_MS
  ) {
    return {
      configured: true,
      connected: lastSchemaCheck.connected,
      schemaReady: lastSchemaCheck.ready,
      reason: lastSchemaCheck.reason,
    };
  }

  const client = getSupabaseAdmin();
  if (!client) {
    return {
      configured: false,
      connected: false,
      schemaReady: false,
      reason: 'Supabase admin client could not be initialized.',
    };
  }

  try {
    const [usersCheck, propsCheck] = await Promise.all([
      client.from('users').select('id').limit(1),
      client.from('properties').select('id').limit(1),
    ]);

    if (usersCheck.error || propsCheck.error) {
      const classified = classifySupabaseError(usersCheck.error || propsCheck.error);
      const connected = !classified.isNetworkError;
      lastSchemaCheck = {
        checkedAt: Date.now(),
        connected,
        ready: false,
        reason: classified.reason,
      };
      return {
        configured: true,
        connected,
        schemaReady: false,
        reason: classified.reason,
      };
    }

    lastSchemaCheck = { checkedAt: Date.now(), connected: true, ready: true };
    return {
      configured: true,
      connected: true,
      schemaReady: true,
    };
  } catch (err: any) {
    const classified = classifySupabaseError({
      message: err?.message,
      details: err?.cause?.code || err?.cause?.message,
    });
    lastSchemaCheck = {
      checkedAt: Date.now(),
      connected: false,
      ready: false,
      reason: classified.reason,
    };
    return {
      configured: true,
      connected: false,
      schemaReady: false,
      reason: classified.reason,
    };
  }
}
