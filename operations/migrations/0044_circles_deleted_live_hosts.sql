-- APPLIED live on 3 Dec 2026 as migration version 20261203080617. Do not run it again.
-- Account deletion for people who once hosted a live stream.
-- Like 0028-0043 this needs explicit postgres owner approval and a backup first:
-- SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0031_circles_live_history_policy.sql when that is applied (safe on its own too).
--
-- 0031 added ON DELETE RESTRICT from streams."hostId" and "activeHostLeases"."hostId" to users, so
-- deleting such a person failed. The stream history row now survives without its host ("hostId"
-- becomes nullable, ON DELETE SET NULL) and the host's operational lease goes with them (ON DELETE
-- CASCADE; "hostId" is the lease's primary key so it cannot be cleared). Re-running 0031 after this
-- reports drift on these two constraints by design.
--
-- Rollback: every streams."hostId" must be non-null again before restoring NOT NULL and RESTRICT.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $deleted_hosts_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Deleted live hosts require explicit postgres owner approval';
  END IF;
END
$deleted_hosts_guard$;

-- A deleted host leaves stream history behind without blocking the deletion.
ALTER TABLE circles_app.streams ALTER COLUMN "hostId" DROP NOT NULL;
ALTER TABLE circles_app.streams DROP CONSTRAINT IF EXISTS live_stream_host_history_fkey;
ALTER TABLE circles_app.streams
  ADD CONSTRAINT live_stream_host_history_fkey
  FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE SET NULL NOT VALID;
ALTER TABLE circles_app."activeHostLeases" DROP CONSTRAINT IF EXISTS live_lease_host_fkey;
ALTER TABLE circles_app."activeHostLeases"
  ADD CONSTRAINT live_lease_host_fkey
  FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE CASCADE NOT VALID;

COMMIT;
