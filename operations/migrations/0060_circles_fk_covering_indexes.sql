-- RETIRED. Never applied, and it never needs to be. It is kept as a read-only check, not a change.
--
-- It was prepared (as 0052) to add a covering btree index for 6 foreign keys that 0055 does not
-- cover: circles."pinnedPostId", comments."authorId", "moderationCases"."subjectUserId",
-- reports."reporterId", "circlePrompts"."updatedBy" and "promptPosts"."circleId".
-- The preflight on 3 Dec 2026 found that live already has a valid index led by each of these
-- columns, built by earlier remediation under other names, for example
-- circles_app_circles_pinned_post_id_fk_idx, comments_author_idx, moderation_cases_subject_user_idx,
-- reports_reporter_idx, circle_prompts_updated_by_fk_idx and prompt_posts_circle_id_fk_idx.
-- Creating it would only have built 6 duplicate indexes, so it was retired the same day.
--
-- The check below raises an error if any of those columns has lost its covering index, rather than
-- quietly passing. It creates, alters and writes nothing.

BEGIN;
SET LOCAL statement_timeout = '15s';

DO $retired_0060$
DECLARE
  uncovered text;
BEGIN
  SELECT pg_catalog.string_agg(expected.relation_name || '.' || expected.column_name, ', ')
  INTO uncovered
  FROM (
    VALUES
      ('circles_app.circles', 'pinnedPostId'),
      ('circles_app.comments', 'authorId'),
      ('circles_app."moderationCases"', 'subjectUserId'),
      ('circles_app.reports', 'reporterId'),
      ('circles_publish."circlePrompts"', 'updatedBy'),
      ('circles_publish."promptPosts"', 'circleId')
  ) AS expected(relation_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index AS index_data
    JOIN pg_catalog.pg_attribute AS leading_column
      ON leading_column.attrelid = index_data.indrelid
     AND leading_column.attnum = index_data.indkey[0]
    WHERE index_data.indrelid = pg_catalog.to_regclass(expected.relation_name)
      AND leading_column.attname = expected.column_name
      AND index_data.indisvalid
  );
  IF uncovered IS NOT NULL THEN
    RAISE EXCEPTION 'Retired 0060: these foreign key columns no longer lead a valid index: %', uncovered;
  END IF;
END
$retired_0060$;

COMMIT;
