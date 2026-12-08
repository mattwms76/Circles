-- Opt-in TOTP (authenticator app) for Circles member accounts.
-- APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Required: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- Secrets are stored as base32; enrollment is incomplete until verifiedAt is set. Disabled rows
-- are deleted. The server probes for this table and refuses enroll/verify until it exists.
--
-- Rollback: DROP TABLE circles_app."memberTotp". Email/password and OAuth sign-in keep working.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $member_totp$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Member TOTP requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'circles_app.users is required first';
  END IF;
END
$member_totp$;

CREATE TABLE IF NOT EXISTS circles_app."memberTotp" (
  "userId" integer PRIMARY KEY REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "secret" varchar(64) NOT NULL,
  "verifiedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "member_totp_secret_check" CHECK ("secret" ~ '^[A-Z2-7]{16,64}$')
);

ALTER TABLE circles_app."memberTotp" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."memberTotp" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_member_totp_policy ON circles_app."memberTotp";
CREATE POLICY runtime_member_totp_policy ON circles_app."memberTotp"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."memberTotp";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."memberTotp" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."memberTotp" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."memberTotp" TO circles_app_runtime;

COMMIT;
