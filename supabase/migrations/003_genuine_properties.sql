-- ============================================================================
-- Manual Property Data Collection & CSV Import (Genuine Bengaluru Listings)
-- Migration: 003_genuine_properties.sql
--
-- IMPORTANT: Run this script manually in Supabase Dashboard -> SQL Editor.
-- Idempotent & non-destructive:
--   * Strictly separate from public.properties (13 PROP-BLR-*, 10 DEMO-BLR-*,
--     and 879 HIST-BLR-* historical 2022 records)
--   * Strictly separate from public.current_rental_market_benchmarks
--     (491 RentWise aggregate market records)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Ensure updated_at trigger helper exists (defined in 001_phase2_schema.sql)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. GENUINE PROPERTIES (Admin CSV-collected Bengaluru PGs & Rental Flats)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.genuine_properties (
  id TEXT PRIMARY KEY,
  imported_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 160),
  category TEXT NOT NULL CHECK (category IN ('Student PG', 'Residential')),
  locality TEXT NOT NULL CHECK (char_length(btrim(locality)) >= 2),
  address TEXT NOT NULL CHECK (char_length(btrim(address)) >= 5),
  nearest_hub TEXT NOT NULL DEFAULT '',
  rent INTEGER NOT NULL CHECK (rent > 0),
  deposit INTEGER NOT NULL DEFAULT 0 CHECK (deposit >= 0),

  -- Strictly separate PG room-sharing options from residential BHK values
  residential_bhk TEXT,
  pg_room_sharing TEXT,
  CONSTRAINT chk_genuine_pg_vs_bhk_separation CHECK (
    (
      category = 'Student PG'
      AND pg_room_sharing IS NOT NULL
      AND char_length(btrim(pg_room_sharing)) > 0
      AND residential_bhk IS NULL
    )
    OR
    (
      category = 'Residential'
      AND residential_bhk IS NOT NULL
      AND char_length(btrim(residential_bhk)) > 0
      AND pg_room_sharing IS NULL
    )
  ),

  area_sq_ft INTEGER NOT NULL DEFAULT 0 CHECK (area_sq_ft >= 0),
  furnishing TEXT NOT NULL CHECK (
    furnishing IN ('Fully Furnished', 'Semi-Furnished', 'Unfurnished')
  ),
  amenities JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Contact preservation allowed ONLY with explicit consent
  contact_consent BOOLEAN NOT NULL DEFAULT FALSE,
  contact_info TEXT NOT NULL DEFAULT '',
  CONSTRAINT chk_genuine_contact_consent CHECK (
    contact_consent = TRUE OR char_length(btrim(contact_info)) = 0
  ),

  -- Source provenance & availability tracking
  source_name TEXT NOT NULL CHECK (char_length(btrim(source_name)) >= 2),
  source_url TEXT NOT NULL CHECK (source_url ~* '^https?://'),
  availability_confirmation_date DATE NOT NULL,
  is_currently_available BOOLEAN NOT NULL DEFAULT FALSE,
  availability_confirmed_at TIMESTAMPTZ,

  -- Moderation & Admin details/source verification (defaults to Pending Audit)
  verification_status TEXT NOT NULL DEFAULT 'Pending Audit'
    CHECK (verification_status IN ('Pending Audit', 'Verified', 'Rejected')),
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  details_verified_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  details_verified_at TIMESTAMPTZ,
  verification_notes TEXT NOT NULL DEFAULT '',

  -- Spatial & catalog metadata
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  distance_to_hub_km NUMERIC(6,2) NOT NULL DEFAULT 1.5,
  transport JSONB NOT NULL DEFAULT '{"metroConnectivity":false,"nearestMetroStation":"Nearest Corridor Station","distanceToMetroKm":2.0,"busStopProximity":"Local BMTC Corridor","cabsAvailability":"Good","transportDataStatus":"unknown"}'::jsonb,
  community_score INTEGER NOT NULL DEFAULT 0 CHECK (community_score BETWEEN 0 AND 100),
  community_breakdown JSONB NOT NULL DEFAULT '{"safetyAndLighting":0,"walkabilityAndTransit":0,"socialAndDining":0,"civicInfrastructure":0,"noiseAndCleanliness":0,"status":"unknown"}'::jsonb,
  primary_image_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',

  -- Batch & duplicate detection metadata
  csv_batch_id TEXT NOT NULL DEFAULT '',
  dedupe_fingerprint TEXT NOT NULL UNIQUE,
  normalized_source_url TEXT NOT NULL DEFAULT '',

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_genuine_properties_updated_at ON public.genuine_properties;
CREATE TRIGGER trg_genuine_properties_updated_at
  BEFORE UPDATE ON public.genuine_properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. GENUINE VERIFICATION LOGS (Immutable Admin Audit Trail)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.genuine_verification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  genuine_property_id TEXT NOT NULL REFERENCES public.genuine_properties(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL DEFAULT 'details_verification'
    CHECK (action_type IN ('csv_import', 'details_verification', 'availability_update', 'edit')),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  previous_approval TEXT,
  new_approval TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_genuine_properties_visibility
  ON public.genuine_properties(is_published, approval_status);
CREATE INDEX IF NOT EXISTS idx_genuine_properties_category
  ON public.genuine_properties(category);
CREATE INDEX IF NOT EXISTS idx_genuine_properties_locality
  ON public.genuine_properties(locality);
CREATE INDEX IF NOT EXISTS idx_genuine_properties_avail_date
  ON public.genuine_properties(availability_confirmation_date DESC);
CREATE INDEX IF NOT EXISTS idx_genuine_properties_source_url
  ON public.genuine_properties(normalized_source_url);
CREATE INDEX IF NOT EXISTS idx_genuine_verification_logs_prop
  ON public.genuine_verification_logs(genuine_property_id, created_at DESC);

-- ============================================================================
-- 4. LEAST-PRIVILEGE GRANTS & ROW LEVEL SECURITY (RLS)
-- ============================================================================
REVOKE ALL ON public.genuine_properties FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.genuine_verification_logs FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.genuine_properties TO service_role;
GRANT ALL ON public.genuine_verification_logs TO service_role;
GRANT SELECT ON public.genuine_properties TO anon, authenticated;

ALTER TABLE public.genuine_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.genuine_verification_logs ENABLE ROW LEVEL SECURITY;

-- Public read access ONLY for Admin-approved & published genuine listings
DROP POLICY IF EXISTS "Public read approved published genuine properties" ON public.genuine_properties;
CREATE POLICY "Public read approved published genuine properties"
  ON public.genuine_properties
  FOR SELECT
  TO anon, authenticated
  USING (
    is_published = TRUE
    AND approval_status = 'approved'
  );

-- Explicit deny-all RLS policy for audit logs on client roles
DROP POLICY IF EXISTS "Deny client access to genuine_verification_logs" ON public.genuine_verification_logs;
CREATE POLICY "Deny client access to genuine_verification_logs"
  ON public.genuine_verification_logs
  FOR ALL
  TO anon, authenticated
  USING (FALSE)
  WITH CHECK (FALSE);
