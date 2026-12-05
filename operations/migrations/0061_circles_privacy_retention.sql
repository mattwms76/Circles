-- PREPARED ONLY. Apply after 0060 with explicit postgres owner approval and backup.
-- Block held-circle deletion rather than fabricate a successor/erase third-party evidence.
-- Keep the existing own-account erasure exception; no universal user/content hold is added.
-- A circle may not disappear while a live stream could enter the global SET NULL branch.
-- Serving visibility never releases a physical Story reference; only owner purge does.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Privacy retention requires explicit postgres owner approval';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = pg_catalog.to_regclass('circles_app."contentTakedowns"')
      AND attname = 'purgedAt' AND NOT attisdropped)
    OR pg_catalog.to_regclass('circles_stories.stories') IS NULL
    OR pg_catalog.to_regclass('circles_app."moderationAppeals"') IS NULL
    OR pg_catalog.to_regclass('circles_app."circleBans"') IS NULL THEN
    RAISE EXCEPTION 'Privacy retention requires the complete 0060 prerequisite schema';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = pg_catalog.to_regprocedure('circles_stories.purge_expired_stories(interval)')
      AND p.proowner = 'postgres'::pg_catalog.regrole AND p.prosecdef AND p.prokind = 'f'
      AND p.prorettype = 'integer'::pg_catalog.regtype AND p.pronargdefaults = 1
      AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=pg_catalog']::text[]
      AND p.proacl = ARRAY['postgres=X/postgres']::pg_catalog.aclitem[]
      AND pg_catalog.md5(p.prosrc) = '085782e27726595a99f00af04ba44bae'
    LIMIT 1
  ) THEN
    RAISE EXCEPTION 'Story purge preceding 0060 definition/owner/ACL drift';
  END IF;
END
$guard$;

CREATE FUNCTION circles_app.circle_has_retained_evidence(p_circle_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $evidence$
  SELECT EXISTS (
    SELECT 1 FROM circles_app."moderationCases" mc
    WHERE mc."circleId" = p_circle_id AND (
      mc.status = 'open' OR EXISTS (
        SELECT 1 FROM circles_app."moderationAppeals" a
        WHERE a."caseId" = mc.id AND a.status = 'pending' LIMIT 1
      )
    ) LIMIT 1
  ) OR EXISTS (
    SELECT 1 FROM circles_app."contentTakedowns" t
    WHERE t."purgedAt" IS NULL AND (
      (t."targetType" = 'post' AND (
        EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.id = t."targetId" AND p."circleId" = p_circle_id LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app."moderationCases" mc
          WHERE mc."sourcePostId" = t."targetId" AND mc."circleId" = p_circle_id LIMIT 1)
      ))
      OR (t."targetType" = 'story' AND EXISTS (SELECT 1 FROM circles_stories.stories s
        WHERE s.id = t."targetId" AND s."circleId" = p_circle_id LIMIT 1))
      OR (t."targetType" = 'comment' AND EXISTS (SELECT 1 FROM circles_app.comments c
        JOIN circles_app.posts p ON p.id = c."postId"
        WHERE c.id = t."targetId" AND p."circleId" = p_circle_id LIMIT 1))
      OR (t."targetType" = 'message' AND EXISTS (SELECT 1 FROM circles_app.messages m
        JOIN circles_app.conversations c ON c.id = m."conversationId"
        WHERE m.id = t."targetId" AND c."circleId" = p_circle_id LIMIT 1))
      OR (t."targetType" = 'live_stream' AND EXISTS (SELECT 1 FROM circles_app.streams s
        WHERE s.id = t."targetId" AND s."circleId" = p_circle_id LIMIT 1))
    ) LIMIT 1
  ) OR EXISTS (
    SELECT 1 FROM circles_app."safetyReports" r WHERE r.status = 'open' AND (
      (r."targetType" = 'post' AND EXISTS (SELECT 1 FROM circles_app.posts p
        WHERE p.id = r."targetId" AND p."circleId" = p_circle_id LIMIT 1))
      OR (r."targetType" = 'story' AND EXISTS (SELECT 1 FROM circles_stories.stories s
        WHERE s.id = r."targetId" AND s."circleId" = p_circle_id LIMIT 1))
      OR (r."targetType" = 'comment' AND EXISTS (SELECT 1 FROM circles_app.comments c
        JOIN circles_app.posts p ON p.id = c."postId"
        WHERE c.id = r."targetId" AND p."circleId" = p_circle_id LIMIT 1))
      OR (r."targetType" = 'message' AND EXISTS (SELECT 1 FROM circles_app.messages m
        JOIN circles_app.conversations c ON c.id = m."conversationId"
        WHERE m.id = r."targetId" AND c."circleId" = p_circle_id LIMIT 1))
      OR (r."targetType" = 'live_stream' AND EXISTS (SELECT 1 FROM circles_app.streams s
        WHERE s.id = r."targetId" AND s."circleId" = p_circle_id LIMIT 1))
    ) LIMIT 1
  ) LIMIT 1;
$evidence$;
ALTER FUNCTION circles_app.circle_has_retained_evidence(integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.circle_has_retained_evidence(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION circles_app.circle_has_retained_evidence(integer) TO circles_app_runtime;

-- Platform report/takedown paths do not all take the circle lock themselves. Fence new
-- evidence under the same parent lock, so it cannot commit between a deletion check/cascade.
CREATE FUNCTION circles_app.lock_circle_retention_target()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $target_lock$
DECLARE parent_id integer; target_parent integer;
BEGIN
  CASE NEW."targetType"
    WHEN 'post' THEN SELECT p."circleId" INTO parent_id FROM circles_app.posts p WHERE p.id = NEW."targetId" LIMIT 1;
    WHEN 'story' THEN SELECT s."circleId" INTO parent_id FROM circles_stories.stories s WHERE s.id = NEW."targetId" LIMIT 1;
    WHEN 'comment' THEN SELECT p."circleId" INTO parent_id FROM circles_app.comments c JOIN circles_app.posts p ON p.id = c."postId" WHERE c.id = NEW."targetId" LIMIT 1;
    WHEN 'message' THEN SELECT c."circleId" INTO parent_id FROM circles_app.messages m JOIN circles_app.conversations c ON c.id = m."conversationId" WHERE m.id = NEW."targetId" LIMIT 1;
    WHEN 'live_stream' THEN SELECT s."circleId" INTO parent_id FROM circles_app.streams s WHERE s.id = NEW."targetId" LIMIT 1;
    ELSE RETURN NEW;
  END CASE;
  -- Global targets and already-purged tombstones preserve their existing policy/contract.
  IF parent_id IS NULL THEN RETURN NEW; END IF;
  PERFORM c.id FROM circles_app.circles c WHERE c.id = parent_id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Circle target no longer available' USING ERRCODE = '23503'; END IF;
  -- The parent may have been deleted while we waited; never commit dangling new evidence.
  CASE NEW."targetType"
    WHEN 'post' THEN SELECT p."circleId" INTO target_parent FROM circles_app.posts p WHERE p.id = NEW."targetId" LIMIT 1;
    WHEN 'story' THEN SELECT s."circleId" INTO target_parent FROM circles_stories.stories s WHERE s.id = NEW."targetId" LIMIT 1;
    WHEN 'comment' THEN SELECT p."circleId" INTO target_parent FROM circles_app.comments c JOIN circles_app.posts p ON p.id = c."postId" WHERE c.id = NEW."targetId" LIMIT 1;
    WHEN 'message' THEN SELECT c."circleId" INTO target_parent FROM circles_app.messages m JOIN circles_app.conversations c ON c.id = m."conversationId" WHERE m.id = NEW."targetId" LIMIT 1;
    WHEN 'live_stream' THEN SELECT s."circleId" INTO target_parent FROM circles_app.streams s WHERE s.id = NEW."targetId" LIMIT 1;
    ELSE RETURN NEW;
  END CASE;
  IF target_parent IS DISTINCT FROM parent_id THEN RAISE EXCEPTION 'Circle target no longer available' USING ERRCODE = '23503'; END IF;
  RETURN NEW;
END
$target_lock$;
ALTER FUNCTION circles_app.lock_circle_retention_target() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.lock_circle_retention_target() FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
CREATE TRIGGER content_takedowns_circle_retention_lock BEFORE INSERT OR UPDATE OF "targetType", "targetId" ON circles_app."contentTakedowns"
FOR EACH ROW EXECUTE FUNCTION circles_app.lock_circle_retention_target();
CREATE TRIGGER safety_reports_circle_retention_lock BEFORE INSERT OR UPDATE OF "targetType", "targetId", status ON circles_app."safetyReports"
FOR EACH ROW EXECUTE FUNCTION circles_app.lock_circle_retention_target();

CREATE FUNCTION circles_app.guard_circle_privacy_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $deletion$
BEGIN
  -- The parent DELETE holds the circle row lock. Supported child/report mutations use the
  -- same parent-first lock order; this is also a backstop against direct runtime cascades.
  IF circles_app.circle_has_retained_evidence(OLD.id) THEN
    RAISE EXCEPTION 'Circle evidence retention has not been released' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM circles_app.streams s
    WHERE s."circleId" = OLD.id AND s.status = 'live' LIMIT 1) THEN
    RAISE EXCEPTION 'End circle live streams before deleting their private audience' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END
$deletion$;
ALTER FUNCTION circles_app.guard_circle_privacy_deletion() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.guard_circle_privacy_deletion() FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
CREATE TRIGGER circles_privacy_delete_guard BEFORE DELETE ON circles_app.circles
FOR EACH ROW EXECUTE FUNCTION circles_app.guard_circle_privacy_deletion();

-- Enforcement survives deletion of its issuer; attribution is cleared, not the ban.
ALTER TABLE circles_app."circleBans" ALTER COLUMN "bannedBy" DROP NOT NULL;
ALTER TABLE circles_app."circleBans" DROP CONSTRAINT "circleBans_bannedBy_fkey";
ALTER TABLE circles_app."circleBans" ADD CONSTRAINT "circleBans_bannedBy_fkey"
  FOREIGN KEY ("bannedBy") REFERENCES circles_app.users(id) ON DELETE SET NULL;

-- Preserve signature, owner-only execution and existing pg_cron ownership/schedule. Bounded
-- batches now release references only after the Story row is actually removed, under the
-- upload lock, instead of using serving predicates or a data-modifying CTE's old snapshot.
CREATE OR REPLACE FUNCTION circles_stories.purge_expired_stories(retention interval DEFAULT interval '7 days')
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $purge$
DECLARE
  story_row record;
  candidate record;
  upload_row record;
  purged integer := 0;
  cutoff timestamptz := pg_catalog.statement_timestamp() - retention;
  still_used boolean;
BEGIN
  IF retention IS NULL OR retention < interval '1 day' THEN
    RAISE EXCEPTION 'Story retention must be at least one day';
  END IF;
  FOR story_row IN
    SELECT s.id, s.media, s."circleId" FROM circles_stories.stories s
    WHERE s."expiresAt" < cutoff
      AND NOT EXISTS (SELECT 1 FROM circles_app."contentTakedowns" t
        WHERE t."targetType" = 'story' AND t."targetId" = s.id
          AND t."purgedAt" IS NULL AND t."purgeAfter" > pg_catalog.statement_timestamp() LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM circles_app."safetyReports" r
        WHERE r."targetType" = 'story' AND r."targetId" = s.id AND r.status = 'open' LIMIT 1)
    ORDER BY s."expiresAt", s.id LIMIT 100
  LOOP
    -- Match circle deletion/report lock order: parent before Story before upload.
    IF story_row."circleId" IS NOT NULL THEN
      PERFORM c.id FROM circles_app.circles c WHERE c.id = story_row."circleId" LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN CONTINUE; END IF;
    END IF;
    SELECT s.id, s.media INTO candidate FROM circles_stories.stories s
      WHERE s.id = story_row.id AND s."expiresAt" < cutoff
        AND NOT EXISTS (SELECT 1 FROM circles_app."contentTakedowns" t
          WHERE t."targetType" = 'story' AND t."targetId" = s.id AND t."purgedAt" IS NULL
            AND t."purgeAfter" > pg_catalog.statement_timestamp() LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM circles_app."safetyReports" r
          WHERE r."targetType" = 'story' AND r."targetId" = s.id AND r.status = 'open' LIMIT 1)
      LIMIT 1 FOR UPDATE OF s SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    -- Claims on all surfaces take this lock before insertion. It prevents a last-reference
    -- release from racing another claim, while hidden/expired rows remain physical references.
    SELECT su.id, su."storageKey" INTO upload_row FROM circles_app."socialUploads" su
      WHERE su.url = candidate.media LIMIT 1 FOR UPDATE;
    DELETE FROM circles_stories.stories WHERE id = candidate.id;
    purged := purged + 1;
    IF upload_row.id IS NOT NULL THEN
      SELECT EXISTS (SELECT 1 FROM circles_app.posts p WHERE p.media = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app."postVideoPosters" p WHERE p.poster = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app.messages m WHERE m.media = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_stories.stories s WHERE s.media = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app.profiles p WHERE p.avatar = candidate.media OR p.cover = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app.circles c WHERE c.image = candidate.media LIMIT 1)
        OR EXISTS (SELECT 1 FROM circles_app.streams s WHERE s.thumbnail = candidate.media LIMIT 1)
        INTO still_used;
      IF NOT still_used THEN
        INSERT INTO circles_app."mediaDeletionJobs" ("storageKey", reason)
          VALUES (upload_row."storageKey", 'story_expired') ON CONFLICT ("storageKey") DO NOTHING;
        DELETE FROM circles_app."socialUploads" WHERE id = upload_row.id;
      END IF;
    END IF;
    WITH tombstoned AS (
      UPDATE circles_app."contentTakedowns" t SET "purgedAt" = pg_catalog.statement_timestamp()
      WHERE t."targetType" = 'story' AND t."targetId" = candidate.id AND t."purgedAt" IS NULL
      RETURNING t."targetId"
    )
    INSERT INTO circles_app."safetyAdminActions" ("adminId", action, "targetType", "targetId", note)
      SELECT NULL, 'purge', 'story', "targetId", 'retention_expired' FROM tombstoned;
  END LOOP;
  RETURN purged;
END
$purge$;
ALTER FUNCTION circles_stories.purge_expired_stories(interval) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_stories.purge_expired_stories(interval) FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
COMMIT;
