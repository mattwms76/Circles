-- APPLIED live outside the tracked migration history: confirmed in the live catalog on
-- 3 Dec 2026. Do not run it again.
-- Audit remediation (28 Nov 2026): more than one reaction kind.
-- Needs explicit postgres owner approval (see the guard).
-- Apply after 0047_circles_media_prefix.sql through the reviewed private PostgreSQL migration
-- process. Safe to re-run: ADD VALUE IF NOT EXISTS.
--
-- What it does
--   * Extends circles_app.reaction_type from a single 'like' to love / celebrate / support.
--     The application already stores reactions with a type; it only ever had one value to store.
--     Note: ALTER TYPE ... ADD VALUE cannot run inside a transaction block on PostgreSQL, so this
--     migration is intentionally NOT wrapped in BEGIN/COMMIT, and each value is added separately.
--     A later migration may use the new values freely; this one only declares them.
--
-- Rollback:
--   PostgreSQL cannot remove an enum value. Rolling back means recreating the type, which the
--   application does not support. Treat this as a one-way change.
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Reaction kinds require explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

DO $reaction_prerequisites$
BEGIN
  IF pg_catalog.to_regtype('circles_app.reaction_type') IS NULL THEN
    RAISE EXCEPTION 'circles_app.reaction_type is required before this migration';
  END IF;
END;
$reaction_prerequisites$;

ALTER TYPE circles_app.reaction_type ADD VALUE IF NOT EXISTS 'love';
ALTER TYPE circles_app.reaction_type ADD VALUE IF NOT EXISTS 'celebrate';
ALTER TYPE circles_app.reaction_type ADD VALUE IF NOT EXISTS 'support';
