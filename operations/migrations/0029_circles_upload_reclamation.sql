-- B61/B15: durable abandoned-upload expiry and confirmed-deletion tombstones.
-- Prepared only; no provider calls, data deletion, accounting release, grants, or scheduler.
-- Prerequisite: 0025. Only the finite state domain is extended; all rows/columns/ACLs/RLS remain.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles.cba06.circles-media-upload-budget.v1'::pg_catalog.text, 0)
);
DO $upload_reclamation_preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint AS constraint_catalog
    WHERE constraint_catalog.conrelid = 'circles_media."socialUploadReservations"'::pg_catalog.regclass
      AND constraint_catalog.conname = 'social_upload_reservations_state_check'::pg_catalog.name
      AND constraint_catalog.contype = 'c'::pg_catalog."char"
      AND constraint_catalog.convalidated
      AND pg_catalog.pg_get_expr(constraint_catalog.conbin, constraint_catalog.conrelid) IN (
        '((state)::text = ANY ((ARRAY[''put_started''::character varying, ''uploaded''::character varying, ''recorded''::character varying])::text[]))'::pg_catalog.text,
        '((state)::text = ANY ((ARRAY[''put_started''::character varying, ''uploaded''::character varying, ''recorded''::character varying, ''expired''::character varying, ''deleted''::character varying])::text[]))'::pg_catalog.text
      )
  ) THEN
    RAISE EXCEPTION 'Upload reclamation requires the exact reviewed v1 or v2 state domain';
  END IF;
END;
$upload_reclamation_preflight$;
ALTER TABLE circles_media."socialUploadReservations"
  DROP CONSTRAINT IF EXISTS social_upload_reservations_state_check;
ALTER TABLE circles_media."socialUploadReservations"
  ADD CONSTRAINT social_upload_reservations_state_check CHECK (
    state IN ('put_started', 'uploaded', 'recorded', 'expired', 'deleted')
  );
COMMIT;

-- Rollback: stop reclamation first. Do NOT map deleted back to a charged state or recreate quota.
-- Prefer disabling only reclamation while retaining the v1/v2-aware admission code.
-- Narrow the check back to the 0025 domain only after an operator verifies there are no expired
-- or deleted rows; otherwise retain this additive domain and its accounting tombstones.
