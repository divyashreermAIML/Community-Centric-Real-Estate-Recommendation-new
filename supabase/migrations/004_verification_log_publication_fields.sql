-- ============================================================================
-- Verification Audit Trail Enhancement: Explicit Publication Transitions
-- Migration: 004_verification_log_publication_fields.sql
--
-- IMPORTANT: Run this script manually in Supabase Dashboard -> SQL Editor.
-- Idempotent, additive & non-destructive:
--   * Adds nullable previous_published and new_published columns to
--     public.verification_logs so publish, unpublish, approve, reject, and
--     moderation transitions record explicit publication states going forward.
--   * Preserves all existing historical verification_logs rows with NULL
--     publication fields (never fabricates or backfills missing states).
--   * Preserves all existing properties, genuine_properties, sample listings,
--     and historical 2022 CSV records, as well as existing RLS policies.
-- ============================================================================

ALTER TABLE public.verification_logs
  ADD COLUMN IF NOT EXISTS previous_published BOOLEAN,
  ADD COLUMN IF NOT EXISTS new_published BOOLEAN;

CREATE INDEX IF NOT EXISTS idx_verification_logs_prop_created
  ON public.verification_logs(property_id, created_at DESC);
