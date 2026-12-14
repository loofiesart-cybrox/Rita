-- Rita: Username Immutability Migration
-- Idempotent, non-destructive.
-- Note: Username uniqueness (UNIQUE + CHECK '^[a-z0-9_]{3,20}$' + idx_profiles_lower_username)
-- and RLS / REVOKE ALL for anon, authenticated, PUBLIC are already enforced by
-- 001_initial_schema.sql and 002_security_hardening.sql.

-- Enforce username immutability at the PostgreSQL trigger level so NO role
-- (including service_role / privileged server operations) can mutate a claimed username.
CREATE OR REPLACE FUNCTION public.prevent_profile_username_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.username IS DISTINCT FROM OLD.username THEN
    RAISE EXCEPTION 'Username is immutable and cannot be changed once claimed'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'trg_profiles_immutable_username'
      AND tgrelid = 'public.profiles'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_profiles_immutable_username
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_profile_username_update();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
