-- Rewrite the media prefix on upload reservations. PREPARED ONLY -- not applied live.
-- Like 0028-0046 this needs explicit postgres owner approval and a backup first:
-- SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the same session.
-- Apply after 0047_circles_media_prefix.sql.
--
-- Why this is separate from 0047
--   0047 rewrote /manus-storage/ -> /media/ on the text columns that display media,
--   but not on circles_media."socialUploadReservations".url. Reclamation compares the
--   stored url against managedSocialMediaUrlForKey(storageKey), which always returns
--   the /media/ prefix, so every pre-0047 reservation fails that check forever and
--   returns "no_longer_eligible":
--
--     reservation.url !== candidate.url
--     managedSocialMediaUrlForKey(reservation.storageKey) !== reservation.url
--     upload.url !== reservation.url                    (once socialUploads moved on)
--
--   The consequence is not a display issue: the reservation's charge in
--   circles_media."socialUploadBudgets" is never released and its object is never
--   deleted, so an account that uploaded before the prefix change permanently loses
--   budget headroom against the 64-object / 512MB caps, with no way to reclaim it.
--
--   Kept as its own migration rather than an edit to 0047 so a database where 0047
--   already ran still gets repaired.
--
-- Safe to re-run: the UPDATE is predicated on the legacy prefix.
--
-- Rollback: the rewrite is lossless for matching rows (a pure prefix substitution),
-- so no specific rollback is required. Restoring the old spelling would re-break
-- reclamation, so do not reverse it.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.media_prefix_v1'::text, 0)
);

DO $reservation_prefix_guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Reservation media prefix rewrite requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
  IF pg_catalog.to_regclass('circles_media."socialUploadReservations"') IS NULL THEN
    RAISE EXCEPTION 'circles_media."socialUploadReservations" must exist before 0048';
  END IF;
END
$reservation_prefix_guard$;

UPDATE circles_media."socialUploadReservations"
SET url = replace(url, '/manus-storage/', '/media/')
WHERE url LIKE '/manus-storage/%';

COMMIT;
