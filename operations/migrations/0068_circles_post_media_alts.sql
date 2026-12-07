-- Image and video descriptions (alt text) for posts, written by the author after publishing.
-- APPLIED live on 7 Dec 2026 with postgres owner approval. Do not run it again.
-- (Application needed SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session.)
--
-- A separate table rather than a posts column, like 0058, so code that ships before this migration
-- keeps reading posts unchanged; the server probes for the table and skips descriptions until it
-- exists. Nothing existing is rewritten.
--
-- Rollback: DROP TABLE circles_app."postMediaAlts". Posts keep working without descriptions.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $post_media_alts$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Post media descriptions require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.posts') IS NULL THEN
    RAISE EXCEPTION 'circles_app.posts is required first';
  END IF;
END
$post_media_alts$;

CREATE TABLE IF NOT EXISTS circles_app."postMediaAlts" (
  "postId" integer PRIMARY KEY REFERENCES circles_app.posts("id") ON DELETE CASCADE,
  "alt" varchar(1000) NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "post_media_alts_alt_check" CHECK (pg_catalog.length(pg_catalog.btrim("alt")) > 0)
);

ALTER TABLE circles_app."postMediaAlts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."postMediaAlts" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS runtime_post_media_alts_policy ON circles_app."postMediaAlts";
CREATE POLICY runtime_post_media_alts_policy ON circles_app."postMediaAlts"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."postMediaAlts";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."postMediaAlts" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON TABLE circles_app."postMediaAlts" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."postMediaAlts" TO circles_app_runtime;
COMMIT;
