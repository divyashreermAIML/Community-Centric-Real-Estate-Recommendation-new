-- ============================================================================
-- CivicRealms BLR — Production Persistence for User Preferences, Watchlists,
-- Provider Account Type, and Property View Metrics
-- Migration: 005_user_preferences_and_metrics.sql
--
-- IMPORTANT: Run this script manually in Supabase Dashboard -> SQL Editor
-- after 001_phase2_schema.sql has been applied.
-- Idempotent, additive & non-destructive:
--   * Preserves all existing tables and rows from migrations 001-004.
--   * Enables Row Level Security (RLS) with deny-all client policies so
--     only the authorized backend service role reads/writes these tables.
-- ============================================================================

-- ============================================================================
-- 1. USER PREFERENCES & PROVIDER ACCOUNT TYPE (1:1 per public.users.id)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  onboarding_preferences JSONB,
  provider_account_type TEXT
    CHECK (
      provider_account_type IS NULL OR provider_account_type IN (
        'Individual Owner',
        'Landlord',
        'Real-Estate Agent / Broker',
        'Builder / Developer',
        'PG & Co-Living Operator'
      )
    ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_user_preferences_provider_type
  ON public.user_preferences(provider_account_type)
  WHERE provider_account_type IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_preferences_updated_at
  ON public.user_preferences(updated_at DESC);

-- ============================================================================
-- 2. USER SAVED PROPERTIES / WATCHLIST (Normalized per-user, per-property rows)
--    No FK on property_id because listings span both public.properties and
--    public.genuine_properties (GEN-BLR-*). Ownership is strictly enforced
--    on user_id REFERENCES public.users(id) ON DELETE CASCADE.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_saved_properties (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL
    CHECK (property_id ~ '^[A-Za-z0-9_-]{3,80}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, property_id)
);

DROP TRIGGER IF EXISTS trg_user_saved_properties_updated_at ON public.user_saved_properties;
CREATE TRIGGER trg_user_saved_properties_updated_at
  BEFORE UPDATE ON public.user_saved_properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_user_saved_properties_user_created
  ON public.user_saved_properties(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_saved_properties_property_id
  ON public.user_saved_properties(property_id);

-- ============================================================================
-- 3. PROPERTY VIEW METRICS (Atomic per-property view counters)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.property_view_metrics (
  property_id TEXT PRIMARY KEY
    CHECK (property_id ~ '^[A-Za-z0-9_-]{3,80}$' AND property_id NOT LIKE 'HIST-BLR-%'),
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_property_view_metrics_updated_at ON public.property_view_metrics;
CREATE TRIGGER trg_property_view_metrics_updated_at
  BEFORE UPDATE ON public.property_view_metrics
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_property_view_metrics_views_desc
  ON public.property_view_metrics(view_count DESC, updated_at DESC);

-- ============================================================================
-- 4. ATOMIC VIEW-COUNT INCREMENT RPC (Race-safe across Cloud Run instances)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.increment_property_view_count(p_property_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next INTEGER;
  v_tracked_count INTEGER;
BEGIN
  IF p_property_id IS NULL
     OR p_property_id !~ '^[A-Za-z0-9_-]{3,80}$'
     OR p_property_id LIKE 'HIST-BLR-%' THEN
    RETURN 0;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.property_view_metrics WHERE property_id = p_property_id
  ) THEN
    SELECT COUNT(*) INTO v_tracked_count FROM public.property_view_metrics;
    IF v_tracked_count >= 5000 THEN
      RETURN 0;
    END IF;
  END IF;

  INSERT INTO public.property_view_metrics (property_id, view_count, last_viewed_at)
  VALUES (p_property_id, 1, NOW())
  ON CONFLICT (property_id)
  DO UPDATE SET
    view_count = public.property_view_metrics.view_count + 1,
    last_viewed_at = NOW(),
    updated_at = NOW()
  RETURNING view_count INTO v_next;

  RETURN COALESCE(v_next, 0);
END;
$$;

-- ============================================================================
-- 5. LEAST-PRIVILEGE GRANTS & ROW LEVEL SECURITY (RLS)
-- ============================================================================
REVOKE ALL ON public.user_preferences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.user_saved_properties FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.property_view_metrics FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.user_preferences TO service_role;
GRANT ALL ON public.user_saved_properties TO service_role;
GRANT ALL ON public.property_view_metrics TO service_role;

REVOKE ALL ON FUNCTION public.increment_property_view_count(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_property_view_count(TEXT) TO service_role;

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_view_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny client access to user_preferences" ON public.user_preferences;
CREATE POLICY "Deny client access to user_preferences"
  ON public.user_preferences
  FOR ALL
  TO anon, authenticated
  USING (FALSE)
  WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to user_saved_properties" ON public.user_saved_properties;
CREATE POLICY "Deny client access to user_saved_properties"
  ON public.user_saved_properties
  FOR ALL
  TO anon, authenticated
  USING (FALSE)
  WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to property_view_metrics" ON public.property_view_metrics;
CREATE POLICY "Deny client access to property_view_metrics"
  ON public.property_view_metrics
  FOR ALL
  TO anon, authenticated
  USING (FALSE)
  WITH CHECK (FALSE);
