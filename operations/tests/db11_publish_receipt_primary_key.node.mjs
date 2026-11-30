import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL(
    "../migrations/0022_circles_publish_receipt_primary_key.sql",
    import.meta.url,
  ),
  "utf8",
);
const schema = readFileSync(
  new URL("../../drizzle/post-publish-receipt-schema.ts", import.meta.url),
  "utf8",
);
// social-service.ts is only a barrel; the code lives in the domain modules.
const service = [
  "social-circles",
  "social-comments",
  "social-core",
  "social-feed",
  "social-messages",
  "social-posts",
  "social-profiles",
]
  .map((name) =>
    readFileSync(new URL(`../../server/${name}.ts`, import.meta.url), "utf8"),
  )
  .join("\n");

test("DB-11 is retired: 0022 changes nothing and only guards the established receipt contract", () => {
  // The composite primary key was retired: "id" already provides the primary key, and the named
  // UNIQUE constraint already protects (actorId, operationId). See operations/migrations/0022.
  assert.match(migration, /RETIRED/);
  assert.match(migration, /BEGIN;[\s\S]*COMMIT;/);
  assert.match(
    migration,
    /post_publish_receipts_actor_operation_unique[\s\S]*contype = 'u'/,
  );
  assert.match(migration, /post_publish_receipts_pkey[\s\S]*contype = 'p'/);
  assert.doesNotMatch(
    migration,
    /ADD CONSTRAINT\s+post_publish_receipts_pkey/i,
  );
  assert.doesNotMatch(migration, /PRIMARY KEY \("actorId", "operationId"\)/);
});

test("DB-11 never replaces the named unique constraint or tries to promote its owned index", () => {
  assert.doesNotMatch(migration, /DROP\s+CONSTRAINT|DROP\s+INDEX/i);
  assert.doesNotMatch(
    migration,
    /USING\s+INDEX\s+post_publish_receipts_actor_operation_unique/i,
  );
  assert.doesNotMatch(migration, /ALTER\s+TABLE[\s\S]*ADD\s+CONSTRAINT/i);
});

test("DB-11 preserves legacy migration SQL while Drizzle reflects the captured surrogate receipt primary key", () => {
  // The live catalog has `id` as a GENERATED ALWAYS identity at ordinal 6 with
  // the named constraint post_publish_receipts_pkey PRIMARY KEY (id). Drizzle
  // declares that exact named constraint in the table callback.
  assert.match(
    schema,
    /id: bigint\("id", \{ mode: "bigint" \}\)\s*\.generatedAlwaysAsIdentity\(\)\s*\.notNull\(\)/,
  );
  assert.match(
    schema,
    /primaryKey\(\{\s*name: "post_publish_receipts_pkey",\s*columns: \[table\.id\]\s*\}\)/,
  );
  assert.match(
    schema,
    /unique\("post_publish_receipts_actor_operation_unique"\)\.on\([\s\S]*table\.actorId,[\s\S]*table\.operationId/,
  );
  assert.doesNotMatch(
    schema,
    /primaryKey\(\{[\s\S]*columns: \[table\.actorId, table\.operationId\]/,
  );
  assert.doesNotMatch(
    schema,
    /uniqueIndex\("post_publish_receipts_actor_operation_unique"/,
  );
  assert.match(
    schema,
    /const postPublishReceiptInsertTarget = circlesPublish\.table\([\s\S]*actorId: integer\("actorId"\)[\s\S]*operationId: varchar\("operationId"[\s\S]*payloadHash: varchar\("payloadHash"[\s\S]*postId: integer\("postId"\)/,
  );
  assert.match(
    schema,
    /export function postPublishReceiptInsertProjection\(\)/,
  );
  assert.doesNotMatch(schema, /export const postPublishReceiptInsertTarget/);
});

test("DB-11 preserves the application's explicit actor-operation ON CONFLICT contract", () => {
  assert.match(
    service,
    /const receiptInsert = postPublishReceiptInsertProjection\(\);[\s\S]*\.insert\(receiptInsert\)/,
  );
  assert.match(
    service,
    /\.onConflictDoNothing\(\{[\s\S]*target: \[[\s\S]*postPublishReceipts\.actorId,[\s\S]*postPublishReceipts\.operationId/,
  );
});
