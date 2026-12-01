-- ============================================================================
-- Current Bengaluru Rental Market Benchmarks (Source-Verified Aggregate Data)
--
-- Strictly separate from:
--   1. Historical 2022 Bengaluru records (HIST-BLR-* in public.properties)
--   2. Sample & Demo property listings (PROP-BLR-*, DEMO-BLR-*)
--   3. Illustrative community livability scores
--
-- Source: RentWise Bangalore Rent Index (https://rentwise.devshipit.com/data)
-- License: Creative Commons Attribution 4.0 (CC BY 4.0)
-- Data Type: Aggregate market statistics only (no individual listings or PII)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.current_rental_market_benchmarks (
  id TEXT PRIMARY KEY,
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_file_url TEXT NOT NULL,
  source_license TEXT NOT NULL DEFAULT 'CC BY 4.0',
  data_type TEXT NOT NULL DEFAULT 'aggregate_market_data'
    CHECK (data_type IN ('aggregate_market_data', 'individual_listing')),
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  locality TEXT NOT NULL,
  source_area_id INTEGER,
  bhk_label TEXT NOT NULL,
  bhk_num INTEGER NOT NULL CHECK (bhk_num >= 0 AND bhk_num <= 10),
  median_rent_inr INTEGER NOT NULL CHECK (median_rent_inr > 0),
  p25_rent_inr INTEGER NOT NULL CHECK (p25_rent_inr > 0),
  p75_rent_inr INTEGER NOT NULL CHECK (p75_rent_inr > 0),
  listings_count INTEGER NOT NULL CHECK (listings_count > 0),
  as_of_date DATE NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_latest_for_market BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (source_name, locality, bhk_label, as_of_date)
);

CREATE INDEX IF NOT EXISTS idx_current_market_latest
  ON public.current_rental_market_benchmarks(is_latest_for_market, locality, bhk_label);
CREATE INDEX IF NOT EXISTS idx_current_market_as_of
  ON public.current_rental_market_benchmarks(as_of_date DESC);

-- Least-privilege grants: read-only aggregate statistics for public clients, full control for backend service_role
REVOKE ALL ON public.current_rental_market_benchmarks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.current_rental_market_benchmarks TO service_role;
GRANT SELECT ON public.current_rental_market_benchmarks TO anon, authenticated;

ALTER TABLE public.current_rental_market_benchmarks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read verified aggregate rental benchmarks" ON public.current_rental_market_benchmarks;
CREATE POLICY "Public read verified aggregate rental benchmarks"
  ON public.current_rental_market_benchmarks
  FOR SELECT
  TO anon, authenticated
  USING (data_type = 'aggregate_market_data');
