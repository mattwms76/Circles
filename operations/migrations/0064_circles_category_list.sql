-- APPLIED live on 3 Dec 2026 as migration version 20261203133444, with postgres owner approval.
-- Do not run it again. The guards below are kept as written when it was applied.
-- Moves every circle onto the shared category list (shared/circle-categories.ts) and adds
-- circles_category_check so the database only accepts categories from that list.
--
-- Stored values are matched ignoring case and surrounding space. The older example values map
-- as follows: running -> Fitness, mountains -> Outdoors, coffee -> Food, photo -> Photography.
-- If any circle has a value that is neither on the list nor one of those, the file refuses and
-- changes nothing, so the owner can decide where it belongs.
--
-- updatedAt is left alone because no owner edited these circles. The table is locked for the
-- length of the transaction (5 rows live on 3 Dec 2026), and the lock wait is capped at 2s.
-- Rollback: ALTER TABLE circles_app.circles DROP CONSTRAINT circles_category_check; the mapped
-- values can stay, because Discover filters match both the old and new spellings.

SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

DO $circle_categories$
DECLARE
  unmapped text;
  remaining bigint;
  existing_definition text;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Circle category migration requires explicit postgres owner approval';
  END IF;

  SELECT pg_catalog.pg_get_constraintdef(oid) INTO existing_definition
  FROM pg_catalog.pg_constraint
  WHERE conrelid = 'circles_app.circles'::regclass
    AND conname = 'circles_category_check';
  IF existing_definition IS NOT NULL THEN
    RAISE EXCEPTION 'circles_category_check already exists (%); refusing to continue', existing_definition;
  END IF;

  LOCK TABLE circles_app.circles IN ACCESS EXCLUSIVE MODE;

  CREATE TEMPORARY TABLE circle_category_map (
    stored_value text PRIMARY KEY,
    category text NOT NULL
  ) ON COMMIT DROP;
  INSERT INTO circle_category_map (stored_value, category) VALUES
    ('lifestyle', 'Lifestyle'),
    ('outdoors', 'Outdoors'),
    ('design', 'Design'),
    ('photography', 'Photography'),
    ('fitness', 'Fitness'),
    ('music', 'Music'),
    ('food', 'Food'),
    ('travel', 'Travel'),
    ('books', 'Books'),
    ('gaming', 'Gaming'),
    ('technology', 'Technology'),
    ('art', 'Art'),
    ('running', 'Fitness'),
    ('mountains', 'Outdoors'),
    ('coffee', 'Food'),
    ('photo', 'Photography');

  SELECT pg_catalog.string_agg(DISTINCT pg_catalog.quote_literal(circle.category), ', ')
  INTO unmapped
  FROM circles_app.circles AS circle
  WHERE NOT EXISTS (
    SELECT 1 FROM circle_category_map AS map
    WHERE map.stored_value = pg_catalog.lower(pg_catalog.btrim(circle.category))
  );
  IF unmapped IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing to map circle categories: no mapping for %', unmapped;
  END IF;

  UPDATE circles_app.circles AS circle
  SET category = map.category
  FROM circle_category_map AS map
  WHERE map.stored_value = pg_catalog.lower(pg_catalog.btrim(circle.category))
    AND circle.category IS DISTINCT FROM map.category;

  ALTER TABLE circles_app.circles
    ADD CONSTRAINT circles_category_check CHECK (
      category IN (
        'Lifestyle', 'Outdoors', 'Design', 'Photography', 'Fitness', 'Music',
        'Food', 'Travel', 'Books', 'Gaming', 'Technology', 'Art'
      )
    );

  SELECT pg_catalog.count(*) INTO remaining
  FROM circles_app.circles AS circle
  WHERE circle.category NOT IN (SELECT DISTINCT map.category FROM circle_category_map AS map);
  IF remaining <> 0 THEN
    RAISE EXCEPTION 'Circle categories still outside the list after mapping: %', remaining;
  END IF;
END
$circle_categories$;

COMMIT;
