-- APPLIED live on 1 Dec 2026 as migration version 20261201051935. Do not run it again.
-- Apply before deploying ownership-aware push servers.
-- Old clients cannot securely enable pushes. Legacy rows remain disabled until the
-- authenticated existing owner upgrades using a durable installation credential.
-- Cross-account legacy rows cannot be claimed: re-login as original owner first.
-- Rollback: leave columns and disabled rows in place; old code must not be deployed
-- while notifications are enabled, because it ignores installation ownership.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Push installation ownership requires explicit postgres owner approval';
  END IF;
END
$owner_approval$;
ALTER TABLE circles_app."devicePushTokens"
  ADD COLUMN IF NOT EXISTS "installationSecretHash" varchar(64),
  ADD COLUMN IF NOT EXISTS "pushEnabled" boolean NOT NULL DEFAULT false;
COMMIT;
