-- Idempotency receipts for queued comments.
-- A flush that reaches the server and then fails before the draft is removed retries with the
-- same client id and gets the original comment back. APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Requires postgres owner approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session.
--
-- Rollback: DROP TABLE circles_app."commentClientIds". Comments are unaffected.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Comment client ids require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.comments') IS NULL
    OR pg_catalog.to_regclass('circles_app.posts') IS NULL
    OR pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing: comments, posts, users';
  END IF;
END
$guard$;

CREATE TABLE IF NOT EXISTS circles_app."commentClientIds" (
  "authorId" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "postId" integer NOT NULL REFERENCES circles_app.posts("id") ON DELETE CASCADE,
  "clientCommentId" varchar(96) NOT NULL,
  "commentId" integer NOT NULL REFERENCES circles_app.comments("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("authorId", "postId", "clientCommentId"),
  CONSTRAINT "comment_client_ids_id_check" CHECK ("clientCommentId" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "comment_client_ids_comment_idx"
  ON circles_app."commentClientIds" ("commentId");

ALTER TABLE circles_app."commentClientIds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."commentClientIds" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_comment_client_ids_policy ON circles_app."commentClientIds";
CREATE POLICY runtime_comment_client_ids_policy ON circles_app."commentClientIds"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."commentClientIds";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."commentClientIds" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."commentClientIds" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."commentClientIds" TO circles_app_runtime;

COMMIT;
