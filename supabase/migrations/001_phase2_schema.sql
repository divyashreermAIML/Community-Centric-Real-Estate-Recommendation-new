-- ============================================================================
-- Phase 2: Community-Centric Real Estate Decision Support System (Bengaluru)
-- Database Schema, Grants, and Row Level Security (RLS) Policies
--
-- IMPORTANT: Run this script manually in Supabase Dashboard -> SQL Editor.
-- Idempotent & non-destructive: safe to re-run without dropping existing data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger helper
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
-- 1. USERS & PROFILES (Preserves Phase 1 scrypt password_hash & roles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 80),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'owner', 'admin')),
  phone TEXT DEFAULT '',
  persona TEXT NOT NULL DEFAULT 'Student'
    CHECK (persona IN ('Student', 'Working Professional', 'Family', 'Startup / Business')),
  preferred_locality TEXT NOT NULL DEFAULT 'All Localities',
  organization_or_college TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. OWNER & AGENT PROFILES (1:1 extension for owner/agent verification)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.owner_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  agency_name TEXT DEFAULT '',
  rera_or_license_id TEXT DEFAULT '',
  business_address TEXT DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'Pending Audit'
    CHECK (verification_status IN ('Verified', 'Pending Audit', 'Rejected')),
  verified_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_owner_profiles_updated_at ON public.owner_profiles;
CREATE TRIGGER trg_owner_profiles_updated_at
  BEFORE UPDATE ON public.owner_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. PROPERTIES (Preserves PROP-BLR-001..013 IDs & MCDA fields)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.properties (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Student PG', 'Residential', 'Commercial')),
  location TEXT NOT NULL,
  locality TEXT NOT NULL,
  rent INTEGER NOT NULL CHECK (rent > 0),
  deposit INTEGER NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  distance NUMERIC(6,2) NOT NULL DEFAULT 0,
  nearest_hub TEXT NOT NULL,
  amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
  transport JSONB NOT NULL,
  community_score INTEGER NOT NULL CHECK (community_score BETWEEN 0 AND 100),
  community_breakdown JSONB NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'Pending Audit'
    CHECK (verification_status IN ('Demo Verified', 'Pending Audit', 'Academic Dataset', 'Verified', 'Rejected')),
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  data_source_type TEXT NOT NULL DEFAULT 'sample'
    CHECK (data_source_type IN ('sample', 'verified', 'aggregate')),
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  primary_image_url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  specs JSONB NOT NULL,
  is_custom_added BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_properties_updated_at ON public.properties;
CREATE TRIGGER trg_properties_updated_at
  BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. PROPERTY IMAGES (Multi-image support per property)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.property_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  caption TEXT DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. PROPERTY ENQUIRIES (Protected user -> owner messaging)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.property_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  sender_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  owner_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  sender_phone TEXT DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_enquiries_updated_at ON public.property_enquiries;
CREATE TRIGGER trg_enquiries_updated_at
  BEFORE UPDATE ON public.property_enquiries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. VERIFICATION LOGS (Immutable Admin Audit Trail)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.verification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  previous_approval TEXT,
  new_approval TEXT NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. USER FEEDBACK (Logged-in user feedback & admin review workflow)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  property_id TEXT REFERENCES public.properties(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (
      category IN (
        'general',
        'recommendation_accuracy',
        'property_data',
        'bug_report',
        'feature_request',
        'community_safety'
      )
    ),
  rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  message TEXT NOT NULL CHECK (char_length(btrim(message)) BETWEEN 5 AND 2000),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'in_review', 'resolved', 'archived')),
  admin_notes TEXT NOT NULL DEFAULT '' CHECK (char_length(admin_notes) <= 1000),
  reviewed_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_feedback_updated_at ON public.user_feedback;
CREATE TRIGGER trg_user_feedback_updated_at
  BEFORE UPDATE ON public.user_feedback
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 8. INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_properties_visibility
  ON public.properties(is_published, approval_status, is_private);
CREATE INDEX IF NOT EXISTS idx_properties_locality ON public.properties(locality);
CREATE INDEX IF NOT EXISTS idx_properties_category ON public.properties(category);
CREATE INDEX IF NOT EXISTS idx_properties_owner ON public.properties(owner_id);
CREATE INDEX IF NOT EXISTS idx_property_images_prop ON public.property_images(property_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_property ON public.property_enquiries(property_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_owner ON public.property_enquiries(owner_id);
CREATE INDEX IF NOT EXISTS idx_verification_logs_prop ON public.verification_logs(property_id);
CREATE INDEX IF NOT EXISTS idx_user_feedback_user_id ON public.user_feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_user_feedback_status ON public.user_feedback(status);
CREATE INDEX IF NOT EXISTS idx_user_feedback_submitted_at ON public.user_feedback(submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_feedback_property_id ON public.user_feedback(property_id);

-- ============================================================================
-- 9. LEAST-PRIVILEGE DATABASE GRANTS
-- ============================================================================
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Backend service role (used strictly server-side via SUPABASE_SECRET_KEY)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Public/anon & authenticated roles get ONLY SELECT on public catalog tables (filtered by RLS)
GRANT SELECT ON public.properties, public.property_images TO anon, authenticated;

-- ============================================================================
-- 10. ROW LEVEL SECURITY (RLS) ON EVERY TABLE
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

-- Public visibility: ONLY approved, published, non-private properties
DROP POLICY IF EXISTS "Public read approved published properties" ON public.properties;
CREATE POLICY "Public read approved published properties"
  ON public.properties
  FOR SELECT
  TO anon, authenticated
  USING (
    is_published = TRUE
    AND approval_status = 'approved'
    AND is_private = FALSE
  );

-- Public images: ONLY for approved, published, non-private properties
DROP POLICY IF EXISTS "Public read images of approved published properties" ON public.property_images;
CREATE POLICY "Public read images of approved published properties"
  ON public.property_images
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = property_images.property_id
        AND p.is_published = TRUE
        AND p.approval_status = 'approved'
        AND p.is_private = FALSE
    )
  );

-- Explicit deny-all RLS policies for anon/authenticated on private & PII tables
DROP POLICY IF EXISTS "Deny client access to users" ON public.users;
CREATE POLICY "Deny client access to users"
  ON public.users FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to owner_profiles" ON public.owner_profiles;
CREATE POLICY "Deny client access to owner_profiles"
  ON public.owner_profiles FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to property_enquiries" ON public.property_enquiries;
CREATE POLICY "Deny client access to property_enquiries"
  ON public.property_enquiries FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to verification_logs" ON public.verification_logs;
CREATE POLICY "Deny client access to verification_logs"
  ON public.verification_logs FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny client access to user_feedback" ON public.user_feedback;
CREATE POLICY "Deny client access to user_feedback"
  ON public.user_feedback FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

-- ============================================================================
-- 11. SERVER-SIDE EXPRESS SESSIONS (connect-pg-simple & Supabase Store)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_sessions (
  sid VARCHAR NOT NULL COLLATE "default" PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMPTZ(6) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_expire ON public.user_sessions(expire);

REVOKE ALL ON public.user_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_sessions TO service_role;

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny client access to user_sessions" ON public.user_sessions;
CREATE POLICY "Deny client access to user_sessions"
  ON public.user_sessions FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

