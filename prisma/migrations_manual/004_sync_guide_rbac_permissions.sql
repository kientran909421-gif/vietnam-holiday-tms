-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 004 (SYNC GUIDE RBAC PERMISSIONS — BUG-02)
-- Target: Supabase Production dedsraildjllurgrayns
-- Removes excess `operations:edit` and `finance:create` permissions from GUIDE
-- so DB `role_permissions` matches hardened `RBAC_MATRIX` in `src/lib/auth/rbac.ts`.
-- Safe, idempotent, zero impact on users or business records.
-- =============================================================================

BEGIN;

DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.code = 'GUIDE'
  AND (
    (p.module = 'operations' AND p.action = 'edit')
    OR (p.module = 'finance' AND p.action = 'create')
  );

COMMIT;
