/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserProfile } from '../types/auth.ts';
import { resolveWritableDataDir } from './dataDir.ts';
import { getPropertyByIdForActor } from './propertyStore.ts';
import { checkSupabaseReady, getSupabaseAdmin } from './supabaseClient.ts';

export type FeedbackCategory =
  | 'general'
  | 'recommendation_accuracy'
  | 'property_data'
  | 'bug_report'
  | 'feature_request'
  | 'community_safety';

export type FeedbackStatus = 'submitted' | 'in_review' | 'resolved' | 'archived';

export interface UserFeedbackRecord {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userPersona?: string;
  propertyId: string | null;
  propertyName?: string | null;
  category: FeedbackCategory;
  rating: number | null;
  message: string;
  status: FeedbackStatus;
  adminNotes: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  submittedAt: string;
  updatedAt: string;
}

const VALID_CATEGORIES = new Set<FeedbackCategory>([
  'general',
  'recommendation_accuracy',
  'property_data',
  'bug_report',
  'feature_request',
  'community_safety',
]);

const VALID_STATUSES = new Set<FeedbackStatus>([
  'submitted',
  'in_review',
  'resolved',
  'archived',
]);

let inMemoryFeedback: UserFeedbackRecord[] = [];

function getFeedbackFilePath(): string | null {
  const dir = resolveWritableDataDir();
  return dir ? path.join(dir, 'feedback.json') : null;
}

function readLocalFeedbackFile(): UserFeedbackRecord[] {
  const filePath = getFeedbackFilePath();
  if (!filePath) return inMemoryFeedback;
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as UserFeedbackRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalFeedbackFile(items: UserFeedbackRecord[]): void {
  const filePath = getFeedbackFilePath();
  if (!filePath) {
    inMemoryFeedback = [...items];
    return;
  }
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

async function useSupabaseFeedback(): Promise<boolean> {
  const status = await checkSupabaseReady();
  return status.configured && status.schemaReady;
}

function mapRowToFeedback(row: any): UserFeedbackRecord {
  return {
    id: row.id,
    userId: row.user_id,
    propertyId: row.property_id ?? null,
    category: row.category,
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    message: row.message,
    status: row.status,
    adminNotes: row.admin_notes || '',
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

export async function createUserFeedback(
  actor: UserProfile,
  payload: {
    category?: string;
    rating?: number | null;
    propertyId?: string | null;
    message?: string;
  }
): Promise<{ feedback?: UserFeedbackRecord; error?: string; status?: number }> {
  const rawCategory = (payload.category || 'general').trim() as FeedbackCategory;
  if (!VALID_CATEGORIES.has(rawCategory)) {
    return { error: 'Invalid feedback category.', status: 400 };
  }

  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (message.length < 5 || message.length > 2000) {
    return { error: 'Feedback message must be between 5 and 2000 characters.', status: 400 };
  }

  let rating: number | null = null;
  if (payload.rating !== undefined && payload.rating !== null && payload.rating !== ('' as any)) {
    const parsedRating = Number(payload.rating);
    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return { error: 'Rating must be an integer between 1 and 5.', status: 400 };
    }
    rating = parsedRating;
  }

  let propertyId: string | null = null;
  let propertyName: string | null = null;
  if (payload.propertyId && typeof payload.propertyId === 'string' && payload.propertyId.trim()) {
    const cleanPropId = payload.propertyId.trim();
    const prop = await getPropertyByIdForActor(cleanPropId, actor);
    if (!prop) {
      return { error: 'Referenced property was not found or is not accessible.', status: 404 };
    }
    propertyId = prop.id;
    propertyName = prop.name;
  }

  if (await useSupabaseFeedback()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('user_feedback')
      .insert({
        user_id: actor.id,
        property_id: propertyId,
        category: rawCategory,
        rating,
        message,
        status: 'submitted',
        admin_notes: '',
      })
      .select('*')
      .single();

    if (error || !data) {
      console.error('Supabase createUserFeedback error:', error?.message);
      return { error: 'Failed to save feedback to database.', status: 500 };
    }

    const record = mapRowToFeedback(data);
    return {
      feedback: {
        ...record,
        userName: actor.fullName,
        userEmail: actor.email,
        userPersona: actor.persona,
        propertyName,
      },
      status: 201,
    };
  }

  const now = new Date().toISOString();
  const localRecord: UserFeedbackRecord = {
    id: `FB-${crypto.randomUUID()}`,
    userId: actor.id,
    userName: actor.fullName,
    userEmail: actor.email,
    userPersona: actor.persona,
    propertyId,
    propertyName,
    category: rawCategory,
    rating,
    message,
    status: 'submitted',
    adminNotes: '',
    reviewedBy: null,
    reviewedAt: null,
    submittedAt: now,
    updatedAt: now,
  };

  const existing = readLocalFeedbackFile();
  writeLocalFeedbackFile([localRecord, ...existing]);
  return { feedback: localRecord, status: 201 };
}

export async function listUserFeedbackForActor(actor: UserProfile): Promise<{
  feedback?: UserFeedbackRecord[];
  error?: string;
  status?: number;
}> {
  if (await useSupabaseFeedback()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    let query = client
      .from('user_feedback')
      .select('*')
      .order('submitted_at', { ascending: false });

    // Strict non-admin isolation: users & owners can ONLY read their own feedback
    if (actor.role !== 'admin') {
      query = query.eq('user_id', actor.id);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Supabase listUserFeedback error:', error.message);
      return { error: 'Failed to load feedback records.', status: 500 };
    }

    const rows = data || [];
    const propIds = Array.from(
      new Set(rows.map((r: any) => r.property_id).filter(Boolean))
    ) as string[];
    const userIds = Array.from(new Set(rows.map((r: any) => r.user_id).filter(Boolean))) as string[];

    const [propsRes, usersRes] = await Promise.all([
      propIds.length > 0
        ? client.from('properties').select('id, name').in('id', propIds)
        : Promise.resolve({ data: [] as any[] }),
      actor.role === 'admin' && userIds.length > 0
        ? client.from('users').select('id, full_name, email, persona').in('id', userIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const propNameMap = new Map((propsRes.data || []).map((p: any) => [p.id, p.name]));
    const userMap = new Map((usersRes.data || []).map((u: any) => [u.id, u]));

    return {
      feedback: rows.map((row: any) => {
        const base = mapRowToFeedback(row);
        const submitter = userMap.get(base.userId);
        return {
          ...base,
          propertyName: base.propertyId ? propNameMap.get(base.propertyId) || base.propertyId : null,
          userName: submitter?.full_name || (base.userId === actor.id ? actor.fullName : undefined),
          userEmail: submitter?.email || (base.userId === actor.id ? actor.email : undefined),
          userPersona: submitter?.persona || (base.userId === actor.id ? actor.persona : undefined),
        };
      }),
      status: 200,
    };
  }

  const allLocal = readLocalFeedbackFile();
  const visible =
    actor.role === 'admin' ? allLocal : allLocal.filter((f) => f.userId === actor.id);
  return { feedback: visible, status: 200 };
}

export async function reviewUserFeedbackByAdmin(
  feedbackId: string,
  actor: UserProfile,
  payload: { status?: string; adminNotes?: string }
): Promise<{ feedback?: UserFeedbackRecord; error?: string; status?: number }> {
  if (actor.role !== 'admin') {
    return { error: 'Only administrators can review user feedback.', status: 403 };
  }

  const nextStatus = (payload.status || '').trim() as FeedbackStatus;
  if (!VALID_STATUSES.has(nextStatus)) {
    return { error: 'Invalid feedback review status.', status: 400 };
  }

  const adminNotes =
    typeof payload.adminNotes === 'string' ? payload.adminNotes.trim().slice(0, 1000) : '';
  const now = new Date().toISOString();

  if (await useSupabaseFeedback()) {
    const client = getSupabaseAdmin();
    if (!client) {
      return { error: 'Database client unavailable.', status: 503 };
    }

    const { data, error } = await client
      .from('user_feedback')
      .update({
        status: nextStatus,
        admin_notes: adminNotes,
        reviewed_by: actor.id,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', feedbackId)
      .select('*')
      .maybeSingle();

    if (error) {
      console.error('Supabase reviewUserFeedback error:', error.message);
      return { error: 'Failed to update feedback review.', status: 500 };
    }
    if (!data) {
      return { error: 'Feedback entry not found.', status: 404 };
    }

    return { feedback: mapRowToFeedback(data), status: 200 };
  }

  const allLocal = readLocalFeedbackFile();
  const target = allLocal.find((f) => f.id === feedbackId);
  if (!target) {
    return { error: 'Feedback entry not found.', status: 404 };
  }

  const updated: UserFeedbackRecord = {
    ...target,
    status: nextStatus,
    adminNotes,
    reviewedBy: actor.id,
    reviewedAt: now,
    updatedAt: now,
  };
  writeLocalFeedbackFile(allLocal.map((f) => (f.id === feedbackId ? updated : f)));
  return { feedback: updated, status: 200 };
}
