-- RETIRED. This file is prepared-only and was never applied. It is kept as a guard, not a change.
--
-- It was written to add a composite primary key on ("actorId", "operationId") to
-- circles_publish."postPublishReceipts". Migrations 0015, 0016, and 0018 already give that table
-- a primary key on the generated "id", and the composite business key is protected by the named
-- UNIQUE constraint post_publish_receipts_actor_operation_unique. The "id" key provides the formal
-- primary-key metadata this file was meant to add, so the file makes no change.
--
-- The guard below fails loudly if the table is in an unexpected state, instead of silently
-- succeeding.

BEGIN;
DO $retired_receipt_key$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'circles_publish."postPublishReceipts"'::regclass
      AND conname = 'post_publish_receipts_pkey'
      AND contype = 'p'
  ) THEN
    RAISE EXCEPTION 'postPublishReceipts has no primary key; investigate before any change';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'circles_publish."postPublishReceipts"'::regclass
      AND conname = 'post_publish_receipts_actor_operation_unique'
      AND contype = 'u'
  ) THEN
    RAISE EXCEPTION 'postPublishReceipts lost its actor/operation unique constraint';
  END IF;
  RAISE NOTICE 'Retired migration 0022: no change; primary key and unique constraint are present';
END
$retired_receipt_key$;
COMMIT;
