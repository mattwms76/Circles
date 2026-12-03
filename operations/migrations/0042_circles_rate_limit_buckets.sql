-- APPLIED live on 1 Dec 2026 as migration version 20261201050933. Do not run it again.
-- Shared rate-limit counters (sign-in, account data export).
-- Like 0028-0041 this needs explicit postgres owner approval. Production sign-in/export
-- rate limits fail closed until this shared table is installed; development may use a
-- temporary in-memory fallback. Do not apply this migration without owner approval.
-- Rollback: drop the table; counters are disposable.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $rate_limit_buckets$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Rate limit buckets require explicit postgres owner approval';
  END IF;
END
$rate_limit_buckets$;

CREATE TABLE IF NOT EXISTS circles_app."rateLimitBuckets" (
  "bucketKey" varchar(200) PRIMARY KEY,
  "windowStartedAt" timestamp with time zone NOT NULL DEFAULT now(),
  "attempts" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "rate_limit_buckets_window_idx"
  ON circles_app."rateLimitBuckets" ("windowStartedAt");

REVOKE ALL ON TABLE circles_app."rateLimitBuckets"
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE circles_app."rateLimitBuckets"
  TO circles_app_runtime;

ALTER TABLE circles_app."rateLimitBuckets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."rateLimitBuckets" FORCE ROW LEVEL SECURITY;

CREATE POLICY runtime_rate_limit_buckets_policy
  ON circles_app."rateLimitBuckets"
  FOR ALL TO circles_app_runtime
  USING (true) WITH CHECK (true);
COMMIT;
