-- Shared CoinGecko Market Data Cache (Idempotent, Non-Destructive)
-- Stores serialized JSON responses with explicit expires_at timestamps so
-- repeated group-chat queries across serverless workers share one API call.

CREATE TABLE IF NOT EXISTS public.coingecko_cache (
  cache_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coingecko_cache_expires_at
  ON public.coingecko_cache (expires_at);

ALTER TABLE public.coingecko_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coingecko_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.coingecko_cache TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'coingecko_cache'
      AND policyname = 'service_role_all_coingecko_cache'
  ) THEN
    CREATE POLICY service_role_all_coingecko_cache
      ON public.coingecko_cache
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
