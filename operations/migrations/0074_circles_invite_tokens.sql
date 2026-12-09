-- Circle invite tokens for deep-link landing pages.
-- APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Required: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- Owners and moderators mint a short opaque code; redeeming it joins (or requests) the circle after
-- the usual age-space and ban checks. Codes expire and have a use ceiling.
--
-- Rollback: DROP TABLE circles_app."circleInviteTokens". Circles and memberships are unaffected.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $circle_invites$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Circle invite tokens require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.circles') IS NULL
    OR pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing: circles, users';
  END IF;
END
$circle_invites$;

CREATE TABLE IF NOT EXISTS circles_app."circleInviteTokens" (
  "id" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "circleId" integer NOT NULL REFERENCES circles_app.circles("id") ON DELETE CASCADE,
  "createdBy" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "code" varchar(32) NOT NULL,
  "maxUses" integer NOT NULL DEFAULT 50,
  "useCount" integer NOT NULL DEFAULT 0,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "circle_invite_tokens_code_unique" UNIQUE ("code"),
  CONSTRAINT "circle_invite_tokens_code_check" CHECK ("code" ~ '^[A-Za-z0-9_-]{8,32}$'),
  CONSTRAINT "circle_invite_tokens_uses_check" CHECK ("maxUses" BETWEEN 1 AND 500 AND "useCount" >= 0 AND "useCount" <= "maxUses")
);
CREATE INDEX IF NOT EXISTS "circle_invite_tokens_circle_idx"
  ON circles_app."circleInviteTokens" ("circleId", "expiresAt");

ALTER TABLE circles_app."circleInviteTokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."circleInviteTokens" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_circle_invite_tokens_policy ON circles_app."circleInviteTokens";
CREATE POLICY runtime_circle_invite_tokens_policy ON circles_app."circleInviteTokens"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."circleInviteTokens";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."circleInviteTokens" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."circleInviteTokens" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."circleInviteTokens" TO circles_app_runtime;

COMMIT;
