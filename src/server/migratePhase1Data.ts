/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { readLegacyUsersFile } from './authStore.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import {
  buildCatalogSeedProperties,
  mapPropertyToSupabaseRow,
} from './propertyStore.ts';
import {
  checkSupabaseReady,
  getSupabaseAdmin,
  getSupabaseEnvStatus,
  resetSupabaseSchemaCache,
} from './supabaseClient.ts';
import type { Property } from '../types/property.ts';

export interface MigrationReport {
  executed: boolean;
  schemaBootstrapped?: boolean;
  reason?: string;
  usersChecked: number;
  usersInserted: number;
  usersSkippedExisting: number;
  ownerProfilesEnsured: number;
  propertiesChecked: number;
  propertiesInserted: number;
  propertiesSkippedExisting: number;
  propertyImagesInserted: number;
  errors: string[];
}

export function getPhase2MigrationSql(): string {
  const sqlPath = path.resolve(process.cwd(), 'supabase', 'migrations', '001_phase2_schema.sql');
  if (!fs.existsSync(sqlPath)) {
    return '';
  }
  return fs.readFileSync(sqlPath, 'utf8');
}

export function listAllMigrationSqlScripts(): Array<{ filename: string; sql: string }> {
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  const orderedFiles = [
    '001_phase2_schema.sql',
    '002_current_rental_market.sql',
    '003_genuine_properties.sql',
    '004_verification_log_publication_fields.sql',
    '005_user_preferences_and_metrics.sql',
  ];
  return orderedFiles
    .map((filename) => {
      const fullPath = path.join(migrationsDir, filename);
      if (!fs.existsSync(fullPath)) return null;
      return { filename, sql: fs.readFileSync(fullPath, 'utf8') };
    })
    .filter((item): item is { filename: string; sql: string } => Boolean(item));
}

function readLocalPropertiesIfExists(): Property[] {
  const dir = resolveWritableDataDir();
  if (!dir) return [];
  const propFile = path.join(dir, 'properties.json');
  if (!fs.existsSync(propFile)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(propFile, 'utf8'));
    return Array.isArray(parsed) ? (parsed as Property[]) : [];
  } catch {
    return [];
  }
}

async function tryBootstrapSchemaViaPg(): Promise<{ applied: boolean; error?: string }> {
  const pgUrl = process.env.DATABASE_URL?.trim() || process.env.SUPABASE_DB_URL?.trim() || '';
  if (!pgUrl) {
    return { applied: false };
  }

  const sql = getPhase2MigrationSql();
  if (!sql) {
    return { applied: false, error: 'Migration SQL file 001_phase2_schema.sql was not found.' };
  }

  const isLocalPg = pgUrl.includes('localhost') || pgUrl.includes('127.0.0.1');
  const { Pool } = pg;
  const pool = new Pool({
    connectionString: pgUrl,
    max: 2,
    connectionTimeoutMillis: 8_000,
    ssl: isLocalPg ? false : { rejectUnauthorized: false },
  });

  try {
    await pool.query(sql);
    resetSupabaseSchemaCache();
    return { applied: true };
  } catch (err: any) {
    return { applied: false, error: err?.message || 'Failed applying SQL schema via DATABASE_URL.' };
  } finally {
    await pool.end().catch(() => undefined);
  }
}

/**
 * Idempotent, non-destructive Phase 2 migration:
 * - If DATABASE_URL is configured and tables are missing, applies 001_phase2_schema.sql automatically.
 * - Preserves existing Supabase users and modified properties (never overwrites).
 * - Migrates users.json + creates owner_profiles for owners.
 * - Migrates local properties.json (if any) + 13 INITIAL_PROPERTIES
 *   while keeping PROP-BLR-004 and PROP-BLR-009 pending and unpublished.
 */
export async function runPhase2Migration(): Promise<MigrationReport> {
  const report: MigrationReport = {
    executed: false,
    schemaBootstrapped: false,
    usersChecked: 0,
    usersInserted: 0,
    usersSkippedExisting: 0,
    ownerProfilesEnsured: 0,
    propertiesChecked: 0,
    propertiesInserted: 0,
    propertiesSkippedExisting: 0,
    propertyImagesInserted: 0,
    errors: [],
  };

  const envStatus = getSupabaseEnvStatus();
  if (!envStatus.configured) {
    report.reason =
      'Supabase secrets (SUPABASE_URL / SUPABASE_SECRET_KEY) are not configured in runtime environment.';
    return report;
  }

  let ready = await checkSupabaseReady(true);
  if (!ready.schemaReady) {
    const bootstrap = await tryBootstrapSchemaViaPg();
    if (bootstrap.applied) {
      report.schemaBootstrapped = true;
      ready = await checkSupabaseReady(true);
    } else if (bootstrap.error) {
      report.errors.push(bootstrap.error);
    }
  }

  if (!ready.connected || !ready.schemaReady) {
    report.reason =
      ready.reason ||
      'Supabase schema tables are not yet created. Run supabase/migrations/001_phase2_schema.sql in Supabase SQL Editor (or add DATABASE_URL secret) first.';
    return report;
  }

  const client = getSupabaseAdmin();
  if (!client) {
    report.reason = 'Failed to initialize Supabase admin client.';
    return report;
  }

  report.executed = true;

  // 1. Migrate Phase 1 Users (.data/users.json) without overwriting existing records
  const legacyUsers = readLegacyUsersFile();
  report.usersChecked = legacyUsers.length;

  const { data: existingUsersData, error: existingUsersErr } = await client
    .from('users')
    .select('id, email');

  if (existingUsersErr) {
    report.errors.push(`Failed reading existing users: ${existingUsersErr.message}`);
  } else {
    const existingIds = new Set((existingUsersData || []).map((u: any) => u.id));
    const existingEmails = new Set(
      (existingUsersData || []).map((u: any) => String(u.email).toLowerCase())
    );

    for (const user of legacyUsers) {
      const emailLower = user.email.trim().toLowerCase();
      if (existingIds.has(user.id) || existingEmails.has(emailLower)) {
        report.usersSkippedExisting += 1;
        continue;
      }

      const { error: insertErr } = await client.from('users').insert({
        id: user.id,
        full_name: user.fullName,
        email: emailLower,
        password_hash: user.passwordHash,
        role: user.role,
        phone: user.phone || '',
        persona: user.persona,
        preferred_locality: user.preferredLocality || 'All Localities',
        organization_or_college: user.organizationOrCollege || '',
        bio: user.bio || '',
        is_verified: Boolean(user.isVerified),
        created_at: user.createdAt,
        updated_at: user.updatedAt,
      });

      if (insertErr) {
        if (insertErr.code === '23505') {
          report.usersSkippedExisting += 1;
        } else {
          report.errors.push(`User ${user.email}: ${insertErr.message}`);
        }
      } else {
        report.usersInserted += 1;
        existingIds.add(user.id);
        existingEmails.add(emailLower);
      }
    }

    // Ensure owner_profiles rows exist for all owner accounts
    const { data: ownerRows } = await client
      .from('users')
      .select('id, organization_or_college, is_verified')
      .eq('role', 'owner');

    for (const owner of ownerRows || []) {
      const { error: opErr } = await client.from('owner_profiles').upsert(
        {
          user_id: owner.id,
          agency_name: owner.organization_or_college || '',
          verification_status: owner.is_verified ? 'Verified' : 'Pending Audit',
        },
        { onConflict: 'user_id', ignoreDuplicates: true }
      );
      if (!opErr) {
        report.ownerProfilesEnsured += 1;
      }
    }
  }

  // 2. Migrate local properties (if present) + 13 INITIAL_PROPERTIES + 10 DEMO-BLR-* illustrative listings without overwriting modified listings
  const seedSamples = buildCatalogSeedProperties();
  const localProps = readLocalPropertiesIfExists();
  const candidateMap = new Map<string, Property>();

  for (const localProp of localProps) {
    candidateMap.set(localProp.id, localProp);
  }
  for (const sample of seedSamples) {
    if (!candidateMap.has(sample.id)) {
      candidateMap.set(sample.id, sample);
    }
  }

  const candidates = Array.from(candidateMap.values());
  report.propertiesChecked = candidates.length;

  const { data: existingPropsData, error: existingPropsErr } = await client
    .from('properties')
    .select('id');

  if (existingPropsErr) {
    report.errors.push(`Failed reading existing properties: ${existingPropsErr.message}`);
    return report;
  }

  const existingPropIds = new Set((existingPropsData || []).map((p: any) => p.id));

  for (const prop of candidates) {
    if (existingPropIds.has(prop.id)) {
      report.propertiesSkippedExisting += 1;
    } else {
      const row = mapPropertyToSupabaseRow(prop);
      const { error: propErr } = await client
        .from('properties')
        .upsert(row, { onConflict: 'id', ignoreDuplicates: true });

      if (propErr) {
        report.errors.push(`Property ${prop.id}: ${propErr.message}`);
        continue;
      }
      report.propertiesInserted += 1;
      existingPropIds.add(prop.id);
    }

    // Ensure at least one primary image row exists in property_images
    const { data: imgRows } = await client
      .from('property_images')
      .select('id')
      .eq('property_id', prop.id)
      .limit(1);

    if (!imgRows || imgRows.length === 0) {
      const { error: imgErr } = await client.from('property_images').insert({
        property_id: prop.id,
        image_url: prop.imageUrl,
        caption: `${prop.name} Primary View`,
        is_primary: true,
        display_order: 0,
        uploaded_by: prop.ownerId || null,
      });

      if (!imgErr) {
        report.propertyImagesInserted += 1;
      }
    }
  }

  return report;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runPhase2Migration()
    .then((report) => {
      console.log('=== Phase 2 Database Migration Report ===');
      console.log(JSON.stringify(report, null, 2));
      if (!report.executed || report.errors.length > 0) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exitCode = 1;
    });
}
