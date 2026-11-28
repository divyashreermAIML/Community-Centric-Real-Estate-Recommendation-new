/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pg from 'pg';
import type { UserRole } from '../types/auth.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import { checkSupabaseReady, getSupabaseAdmin } from './supabaseClient.ts';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    role?: UserRole;
    createdAt?: string;
  }
}

export type SessionStoreKind =
  | 'connect-pg-simple'
  | 'supabase-user-sessions'
  | 'file-session-store';

interface PersistedSessionRecord {
  sess: session.SessionData;
  expire: string;
}

const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function computeExpirationIso(sess: session.SessionData): string {
  const cookieExpires = sess.cookie?.expires;
  if (cookieExpires) {
    const dt = new Date(cookieExpires);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString();
    }
  }
  const maxAge =
    typeof sess.cookie?.originalMaxAge === 'number'
      ? sess.cookie.originalMaxAge
      : DEFAULT_SESSION_TTL_MS;
  return new Date(Date.now() + Math.max(60_000, maxAge)).toISOString();
}

/**
 * Server-side session store that persists sessions into PostgreSQL `public.user_sessions`
 * via Supabase Secret client when Supabase is active, or falls back safely to a writable
 * JSON session file (`resolveWritableDataDir()/sessions.json`) when running without DB URL.
 */
class AdaptiveServerSessionStore extends session.Store {
  private memoryCache = new Map<string, PersistedSessionRecord>();
  private pruneTimer: NodeJS.Timeout;

  constructor() {
    super();
    this.loadFromDisk();
    this.pruneTimer = setInterval(() => {
      void this.pruneExpiredSessions();
    }, 15 * 60 * 1000);
    this.pruneTimer.unref();
  }

  private getSessionFilePath(): string | null {
    const dir = resolveWritableDataDir();
    return dir ? path.join(dir, 'sessions.json') : null;
  }

  private loadFromDisk(): void {
    const filePath = this.getSessionFilePath();
    if (!filePath || !fs.existsSync(filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<
        string,
        PersistedSessionRecord
      >;
      const now = Date.now();
      for (const [sid, rec] of Object.entries(raw || {})) {
        if (rec && rec.sess && rec.expire && new Date(rec.expire).getTime() > now) {
          this.memoryCache.set(sid, rec);
        }
      }
    } catch {
      // Ignore corrupt session file cleanly
    }
  }

  private flushToDisk(): void {
    const filePath = this.getSessionFilePath();
    if (!filePath) return;
    try {
      const serialized: Record<string, PersistedSessionRecord> = {};
      const now = Date.now();
      for (const [sid, rec] of this.memoryCache.entries()) {
        if (new Date(rec.expire).getTime() > now) {
          serialized[sid] = rec;
        }
      }
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(serialized), { mode: 0o600 });
      fs.renameSync(tmp, filePath);
    } catch {
      // Never crash request handling on fallback file write
    }
  }

  private async isSupabaseStoreReady(): Promise<boolean> {
    const status = await checkSupabaseReady();
    return status.configured && status.schemaReady;
  }

  async pruneExpiredSessions(): Promise<void> {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    let changed = false;

    for (const [sid, rec] of this.memoryCache.entries()) {
      if (new Date(rec.expire).getTime() <= nowMs) {
        this.memoryCache.delete(sid);
        changed = true;
      }
    }
    if (changed) this.flushToDisk();

    if (await this.isSupabaseStoreReady()) {
      const client = getSupabaseAdmin();
      if (client) {
        await client.from('user_sessions').delete().lt('expire', nowIso);
      }
    }
  }

  override get(
    sid: string,
    callback: (err?: unknown, session?: session.SessionData | null) => void
  ): void {
    void (async () => {
      try {
        if (await this.isSupabaseStoreReady()) {
          const client = getSupabaseAdmin();
          if (client) {
            const { data, error } = await client
              .from('user_sessions')
              .select('sess, expire')
              .eq('sid', sid)
              .maybeSingle();

            if (!error && data) {
              if (new Date(data.expire).getTime() <= Date.now()) {
                await client.from('user_sessions').delete().eq('sid', sid);
                callback(null, null);
                return;
              }
              callback(null, data.sess as session.SessionData);
              return;
            }
          }
        }

        const localRec = this.memoryCache.get(sid);
        if (!localRec) {
          callback(null, null);
          return;
        }
        if (new Date(localRec.expire).getTime() <= Date.now()) {
          this.memoryCache.delete(sid);
          this.flushToDisk();
          callback(null, null);
          return;
        }
        callback(null, localRec.sess);
      } catch (err) {
        callback(err);
      }
    })();
  }

  override set(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void
  ): void {
    void (async () => {
      try {
        const expire = computeExpirationIso(sess);
        const record: PersistedSessionRecord = { sess, expire };

        if (await this.isSupabaseStoreReady()) {
          const client = getSupabaseAdmin();
          if (client) {
            const { error } = await client.from('user_sessions').upsert(
              { sid, sess, expire },
              { onConflict: 'sid' }
            );
            if (!error) {
              callback?.(null);
              return;
            }
          }
        }

        this.memoryCache.set(sid, record);
        this.flushToDisk();
        callback?.(null);
      } catch (err) {
        callback?.(err);
      }
    })();
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    void (async () => {
      try {
        this.memoryCache.delete(sid);
        this.flushToDisk();

        if (await this.isSupabaseStoreReady()) {
          const client = getSupabaseAdmin();
          if (client) {
            await client.from('user_sessions').delete().eq('sid', sid);
          }
        }
        callback?.(null);
      } catch (err) {
        callback?.(err);
      }
    })();
  }

  override touch(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void
  ): void {
    void (async () => {
      try {
        const expire = computeExpirationIso(sess);
        const existing = this.memoryCache.get(sid);
        if (existing) {
          existing.expire = expire;
          existing.sess = sess;
          this.flushToDisk();
        }

        if (await this.isSupabaseStoreReady()) {
          const client = getSupabaseAdmin();
          if (client) {
            await client
              .from('user_sessions')
              .update({ sess, expire })
              .eq('sid', sid);
          }
        }
        callback?.(null);
      } catch (err) {
        callback?.(err);
      }
    })();
  }

  close(): void {
    clearInterval(this.pruneTimer);
  }
}

export async function createServerSessionStore(): Promise<{
  store: session.Store;
  storeKind: SessionStoreKind;
  close: () => Promise<void>;
}> {
  const pgConnectionString =
    process.env.DATABASE_URL?.trim() || process.env.SUPABASE_DB_URL?.trim() || '';

  if (pgConnectionString) {
    const isLocalPg =
      pgConnectionString.includes('localhost') ||
      pgConnectionString.includes('127.0.0.1');

    const { Pool } = pg;
    const pool = new Pool({
      connectionString: pgConnectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: isLocalPg ? false : { rejectUnauthorized: false },
    });

    pool.on('error', (err) => {
      console.error('[Session Pool] PostgreSQL idle client error:', err.message);
    });

    const PgSessionStore = connectPgSimple(session);
    const pgStore = new PgSessionStore({
      pool,
      tableName: 'user_sessions',
      createTableIfMissing: true,
      pruneSessionInterval: 900,
      errorLog: (err: unknown) => {
        console.error('[connect-pg-simple] Session store error:', err);
      },
    });

    return {
      store: pgStore,
      storeKind: 'connect-pg-simple',
      close: async () => {
        pgStore.close?.();
        await pool.end().catch(() => undefined);
      },
    };
  }

  const readiness = await checkSupabaseReady();
  const adaptiveStore = new AdaptiveServerSessionStore();

  return {
    store: adaptiveStore,
    storeKind:
      readiness.configured && readiness.schemaReady
        ? 'supabase-user-sessions'
        : 'file-session-store',
    close: async () => {
      adaptiveStore.close();
    },
  };
}
