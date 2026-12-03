-- APPLIED live on 3 Dec 2026 as migration version 20261203122330, with postgres owner approval.
-- Do not run it again. The guards below are kept as written when it was applied.
-- circles_ops.health_runs has row-level security enabled but not forced, so the table owner
-- bypasses it. The only policy already targets postgres, and postgres owns the table, so forcing
-- RLS keeps the daily health job working while closing the bypass for any future owner role.
-- Rehearsal evidence is recorded in docs/database-audit-2026-11-30.md.

SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
BEGIN;
SET LOCAL lock_timeout = '2s';

DO $force_health_rls$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Forcing health_runs RLS requires explicit postgres owner approval';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'circles_ops.health_runs'::regclass
      AND polname = 'circles_ops_health_runs_postgres_admin_policy'
  ) THEN
    RAISE EXCEPTION 'health_runs admin policy is missing; refusing to force RLS';
  END IF;
END
$force_health_rls$;

ALTER TABLE circles_ops.health_runs FORCE ROW LEVEL SECURITY;

COMMIT;
