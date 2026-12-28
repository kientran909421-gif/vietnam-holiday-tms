-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 005 (ENABLE ROW LEVEL SECURITY)
-- Closes direct access through the Supabase Data API (anon / authenticated).
-- No policy is created on purpose: the application only connects through Prisma
-- with the table owner role, which is not subject to RLS (RLS is not FORCED).
-- Idempotent. Rollback: ALTER TABLE public.<table> DISABLE ROW LEVEL SECURITY;
-- Re-run after adding any new table.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

COMMIT;
