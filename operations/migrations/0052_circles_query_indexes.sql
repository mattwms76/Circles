-- Audit remediation (28 Nov 2026): foreign-key, feed keyset and search indexes.
-- STATUS: PREPARED ONLY, NOT applied. Needs explicit postgres owner approval (see the guard below).
-- Apply after 0051_circles_safety_record_retention.sql through the reviewed private PostgreSQL
-- migration process. Safe to re-run: every index is IF NOT EXISTS and checked afterwards.
--
-- NOT TRANSACTIONAL. Run it with plain psql, never with --single-transaction, inside BEGIN/COMMIT
-- or through a runner that wraps a file in a transaction:
--   psql -X -v ON_ERROR_STOP=1 -c "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'" \
--     -f operations/migrations/0052_circles_query_indexes.sql
-- Every index is built with CREATE INDEX CONCURRENTLY, so reads and writes carry on while it
-- builds. If a build fails, PostgreSQL leaves an INVALID index behind; the final check below
-- names it. Drop it with DROP INDEX CONCURRENTLY and run this file again.
--
-- What it does
--   * One btree index on each of the 18 foreign-key columns that had none, so deleting a user,
--     stream or circle no longer scans the child tables (comments.authorId hurt most during
--     account deletion). Five reuse the names prepared earlier in
--     operations/remediation/db07_foreign_key_indexes.sql and current_feature_fk_indexes.sql, so
--     an environment that already ran those keeps its indexes and this is a no-op for them.
--   * Feed keyset indexes that match ORDER BY ("createdAt" DESC, id DESC): the global, circle and
--     author post feeds, a conversation's messages and a post's comments. The narrower indexes
--     they replace (no id) are dropped once the new ones are valid; every query and foreign key
--     they served is a prefix of a replacement.
--   * pg_trgm with GIN trigram indexes on profiles.name, profiles.handle and posts.text, so
--     ILIKE '%term%' search stops scanning the whole table. The extension lives in the
--     "extensions" schema (the Supabase convention). If pg_trgm is already installed somewhere
--     else this file stops before changing anything; move it or adjust the opclass schema.
--
-- Rollback (each line is safe on its own and none of them touches rows):
--   DROP INDEX CONCURRENTLY IF EXISTS <each index created below>;
--   CREATE INDEX CONCURRENTLY posts_created_at_idx ON circles_app.posts ("createdAt");
--   CREATE INDEX CONCURRENTLY posts_circle_created_idx ON circles_app.posts ("circleId", "createdAt");
--   CREATE INDEX CONCURRENTLY posts_author_created_idx ON circles_app.posts ("authorId", "createdAt");
--   CREATE INDEX CONCURRENTLY messages_conversation_created_idx ON circles_app.messages ("conversationId", "createdAt");
--   CREATE INDEX CONCURRENTLY comments_post_created_idx ON circles_app.comments ("postId", "createdAt");
--   DROP EXTENSION IF EXISTS pg_trgm;  -- only if nothing else uses it

SET lock_timeout = '5s';
SET statement_timeout = '30min';

DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Query indexes require explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
  IF pg_catalog.to_regclass('circles_app."accountSuspensions"') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute
      WHERE attrelid = 'circles_app."accountSuspensions"'::pg_catalog.regclass
        AND attname = 'liftedBy' AND NOT attisdropped
    ) THEN
    RAISE EXCEPTION '0051_circles_safety_record_retention must be applied before 0052_circles_query_indexes';
  END IF;
  IF pg_catalog.to_regclass('circles_publish."promptPosts"') IS NULL THEN
    RAISE EXCEPTION '0017_member_features must be applied before 0052_circles_query_indexes';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_extension AS e
    JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname <> 'extensions'
  ) THEN
    RAISE EXCEPTION 'pg_trgm is installed outside the extensions schema; stop and review before indexing';
  END IF;
  -- A half-built index from an earlier failed run would satisfy IF NOT EXISTS; refuse it.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_index AS i
    JOIN pg_catalog.pg_class AS c ON c.oid = i.indexrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('circles_app', 'circles_publish') AND NOT (i.indisvalid AND i.indisready)
  ) THEN
    RAISE EXCEPTION 'An INVALID index exists in circles_app/circles_publish; DROP INDEX CONCURRENTLY it first';
  END IF;
END
$owner_approval$;

-- Two runs must never build concurrently. Session lock: released below, or when psql exits.
DO $single_runner$
BEGIN
  IF NOT pg_catalog.pg_try_advisory_lock(
    pg_catalog.hashtextextended('circles_app.query_indexes_v1', 0)
  ) THEN
    RAISE EXCEPTION '0052 is already running in another session';
  END IF;
END
$single_runner$;

-- 1. Foreign-key indexes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_comments_author_id_fk_idx
  ON circles_app.comments USING btree ("authorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_reports_reporter_id_fk_idx
  ON circles_app.reports USING btree ("reporterId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_moderation_cases_subject_user_id_fk_idx
  ON circles_app."moderationCases" USING btree ("subjectUserId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circle_prompts_updated_by_fk_idx
  ON circles_publish."circlePrompts" USING btree ("updatedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS prompt_posts_circle_id_fk_idx
  ON circles_publish."promptPosts" USING btree ("circleId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_account_suspensions_suspended_by_fk_idx
  ON circles_app."accountSuspensions" USING btree ("suspendedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_account_suspensions_lifted_by_fk_idx
  ON circles_app."accountSuspensions" USING btree ("liftedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_content_takedowns_taken_down_by_fk_idx
  ON circles_app."contentTakedowns" USING btree ("takenDownBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_content_takedowns_lifted_by_fk_idx
  ON circles_app."contentTakedowns" USING btree ("liftedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_active_host_leases_stream_id_fk_idx
  ON circles_app."activeHostLeases" USING btree ("streamId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_live_signals_stream_id_fk_idx
  ON circles_app."liveSignals" USING btree ("streamId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_moderation_appeals_author_id_fk_idx
  ON circles_app."moderationAppeals" USING btree ("authorId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_moderation_appeals_decided_by_id_fk_idx
  ON circles_app."moderationAppeals" USING btree ("decidedById");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_safety_admin_actions_admin_id_fk_idx
  ON circles_app."safetyAdminActions" USING btree ("adminId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_safety_reports_reviewed_by_fk_idx
  ON circles_app."safetyReports" USING btree ("reviewedBy");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_safety_reports_subject_user_id_fk_idx
  ON circles_app."safetyReports" USING btree ("subjectUserId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_streams_circle_id_fk_idx
  ON circles_app.streams USING btree ("circleId");
CREATE INDEX CONCURRENTLY IF NOT EXISTS circles_app_streams_host_id_fk_idx
  ON circles_app.streams USING btree ("hostId");

-- 2. Feed keyset indexes: ("createdAt" DESC, id DESC) with the scoping column first.
CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_created_id_idx
  ON circles_app.posts USING btree ("createdAt" DESC, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_circle_created_id_idx
  ON circles_app.posts USING btree ("circleId", "createdAt" DESC, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_author_created_id_idx
  ON circles_app.posts USING btree ("authorId", "createdAt" DESC, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS messages_conversation_created_id_idx
  ON circles_app.messages USING btree ("conversationId", "createdAt" DESC, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS comments_post_created_id_idx
  ON circles_app.comments USING btree ("postId", "createdAt", id);

-- 3. Trigram search.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE INDEX CONCURRENTLY IF NOT EXISTS profiles_name_trgm_idx
  ON circles_app.profiles USING gin (name extensions.gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS profiles_handle_trgm_idx
  ON circles_app.profiles USING gin (handle extensions.gin_trgm_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_text_trgm_idx
  ON circles_app.posts USING gin (text extensions.gin_trgm_ops);

-- 4. Every index above must be valid before the indexes it supersedes go.
DO $postcondition$
DECLARE
  missing text;
BEGIN
  SELECT pg_catalog.string_agg(expected.name, ', ')
    INTO missing
  FROM pg_catalog.unnest(ARRAY[
    'circles_app_comments_author_id_fk_idx', 'circles_app_reports_reporter_id_fk_idx',
    'circles_app_moderation_cases_subject_user_id_fk_idx', 'circle_prompts_updated_by_fk_idx',
    'prompt_posts_circle_id_fk_idx', 'circles_app_account_suspensions_suspended_by_fk_idx',
    'circles_app_account_suspensions_lifted_by_fk_idx',
    'circles_app_content_takedowns_taken_down_by_fk_idx',
    'circles_app_content_takedowns_lifted_by_fk_idx',
    'circles_app_active_host_leases_stream_id_fk_idx', 'circles_app_live_signals_stream_id_fk_idx',
    'circles_app_moderation_appeals_author_id_fk_idx',
    'circles_app_moderation_appeals_decided_by_id_fk_idx',
    'circles_app_safety_admin_actions_admin_id_fk_idx',
    'circles_app_safety_reports_reviewed_by_fk_idx',
    'circles_app_safety_reports_subject_user_id_fk_idx', 'circles_app_streams_circle_id_fk_idx',
    'circles_app_streams_host_id_fk_idx', 'posts_created_id_idx', 'posts_circle_created_id_idx',
    'posts_author_created_id_idx', 'messages_conversation_created_id_idx',
    'comments_post_created_id_idx', 'profiles_name_trgm_idx', 'profiles_handle_trgm_idx',
    'posts_text_trgm_idx'
  ]) AS expected(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_index AS i ON i.indexrelid = c.oid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE c.relname = expected.name AND n.nspname IN ('circles_app', 'circles_publish')
      AND i.indisvalid AND i.indisready
  );
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION '0052 indexes missing or INVALID: %', missing;
  END IF;
END
$postcondition$;

-- 5. Superseded narrower feed indexes (each is a strict prefix of a replacement above).
DROP INDEX CONCURRENTLY IF EXISTS circles_app.posts_created_at_idx;
DROP INDEX CONCURRENTLY IF EXISTS circles_app.posts_circle_created_idx;
DROP INDEX CONCURRENTLY IF EXISTS circles_app.posts_author_created_idx;
DROP INDEX CONCURRENTLY IF EXISTS circles_app.messages_conversation_created_idx;
DROP INDEX CONCURRENTLY IF EXISTS circles_app.comments_post_created_idx;

SELECT pg_catalog.pg_advisory_unlock(
  pg_catalog.hashtextextended('circles_app.query_indexes_v1', 0)
);

RESET statement_timeout;
RESET lock_timeout;
