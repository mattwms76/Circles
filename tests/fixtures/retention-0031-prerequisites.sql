-- SYNTHETIC reduced fixture prerequisite extracted from actual 0030.
-- Actual 0031 executes unmodified. This does NOT simulate cron/history or full operational migration proof.
CREATE SCHEMA IF NOT EXISTS circles_retention AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA circles_retention FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
CREATE TABLE IF NOT EXISTS circles_retention.holds (
  target text NOT NULL CHECK(target IN ('all','sessions','oauth','live')),
  record_key text NOT NULL DEFAULT '*',
  hold_until timestamptz,
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  PRIMARY KEY(target,record_key)
);
ALTER TABLE circles_retention.holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_retention.holds FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE circles_retention.holds FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
-- The existing OAuth-start path also deletes expired rows. Enforce the same horizon
-- and holds there without granting runtime read access to the private hold registry.
-- Unexpired single-use consumption remains unchanged; holds are not credential replay.
