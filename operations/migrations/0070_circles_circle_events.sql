-- Circle events and RSVPs
-- Events that owners and moderators schedule in a circle, and members' going / maybe / no replies. APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Requires postgres owner approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session.
--
-- Rollback: DROP TABLE circles_app."circleEventRsvps", circles_app."circleEvents". Circles are unaffected.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Circle events and RSVPs require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.circles') IS NULL OR pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing: circles, users';
  END IF;
END
$guard$;

CREATE TABLE IF NOT EXISTS circles_app."circleEvents" (
  "id" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "circleId" integer NOT NULL REFERENCES circles_app.circles("id") ON DELETE CASCADE,
  "creatorId" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "title" varchar(120) NOT NULL,
  "description" varchar(2000) NOT NULL DEFAULT '',
  "location" varchar(200) NOT NULL DEFAULT '',
  "startsAt" timestamptz NOT NULL,
  "endsAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "circle_events_title_check" CHECK (pg_catalog.length(pg_catalog.btrim("title")) > 0),
  CONSTRAINT "circle_events_ends_after_starts_check" CHECK ("endsAt" IS NULL OR "endsAt" > "startsAt")
);
CREATE INDEX IF NOT EXISTS "circle_events_circle_starts_idx" ON circles_app."circleEvents" ("circleId", "startsAt");

CREATE TABLE IF NOT EXISTS circles_app."circleEventRsvps" (
  "eventId" integer NOT NULL REFERENCES circles_app."circleEvents"("id") ON DELETE CASCADE,
  "userId" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "status" varchar(8) NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("eventId", "userId"),
  CONSTRAINT "circle_event_rsvps_status_check" CHECK ("status" IN ('going', 'maybe', 'no'))
);
CREATE INDEX IF NOT EXISTS "circle_event_rsvps_user_idx" ON circles_app."circleEventRsvps" ("userId");

ALTER TABLE circles_app."circleEvents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."circleEvents" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_circle_events_policy ON circles_app."circleEvents";
CREATE POLICY runtime_circle_events_policy ON circles_app."circleEvents"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."circleEvents";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."circleEvents" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."circleEvents" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."circleEvents" TO circles_app_runtime;

ALTER TABLE circles_app."circleEventRsvps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."circleEventRsvps" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_circle_event_rsvps_policy ON circles_app."circleEventRsvps";
CREATE POLICY runtime_circle_event_rsvps_policy ON circles_app."circleEventRsvps"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."circleEventRsvps";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."circleEventRsvps" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."circleEventRsvps" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."circleEventRsvps" TO circles_app_runtime;

COMMIT;
