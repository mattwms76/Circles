# Proposal: repair the dotted alias in 0016_audit_remediation.sql

Status: prepared, verified on a disposable PostgreSQL 17 cluster, NOT applied. Needs owner approval.

## The defect

`operations/migrations/0016_audit_remediation.sql` cannot run as written. Inside the `$drop_receipt_pkey$`
block it uses a dotted table alias:

    FROM unnest(index_.indkey::bigint[]) WITH ORDINALITY AS ordinality.key(attnum, ord)

PostgreSQL rejects a dot in an alias (`syntax error at or near "."`). The same block also refers to
`ordinality.key.ord` and `ordinality.key.attnum`. A fresh replay fails at this block.

## Why the file is not edited in place

0016 is installed migration history. Changing its bytes would change what the migration history
records. The owner must first confirm which text was applied to the live database, and whether that
text had this defect.

## The verified correction

Replace the alias with a plain identifier:

    AS ordinality_key(attnum, ord)
    ORDER BY ordinality_key.ord
    ON ... AND attribute.attnum = ordinality_key.attnum

The corrected block ran with exit code 0 on the disposable cluster, and the guard
`IF EXISTS (...)` was false there, as expected for a database with `post_publish_receipts_pkey` on `id`.

## Options for the owner

1. If live already has 0016 applied from text that parses, do nothing on live. Leave the repository
   file as the record and treat this proposal as fresh-build documentation only.
2. If the live text is identical to the repository file, the live database never ran this block.
   Confirm that before any other action.
3. Either way, a corrective migration is not needed for this block, because its effect is an
   idempotent drop of a redundant key, and that key is already absent on the current schema.
