import { REQUIRED_APPLICATION_COLUMNS } from "./database-recovery-contract.mjs";

/** Accepted foundation through 0066. Optional provider activation remains separate. */
export const REQUIRED_PRIVATE_COLUMNS = Object.freeze({
  "circles_auth.age_verification_requests": [
    "request_id",
    "user_id",
    "method",
    "band",
    "status",
    "attempts",
    "lease_id",
    "lease_until",
    "next_attempt_at",
  ],
  "circles_auth.google_deletion_proofs": [
    "proof_fingerprint",
    "user_id",
    "issuer",
    "subject",
    "expires_at",
  ],
  "circles_auth.google_flows": [
    "state_fingerprint",
    "client_kind",
    "purpose",
    "binding_fingerprint",
    "device_fingerprint",
    "actor_id",
    "session_fingerprint",
    "auth_order",
    "expires_at",
  ],
  "circles_auth.google_handoffs": [
    "ticket_fingerprint",
    "device_fingerprint",
    "purpose",
    "user_id",
    "auth_order",
    "expires_at",
  ],
  "circles_auth.provider_erasure_jobs": [
    "id",
    "receipt_fingerprint",
    "provider",
    "issuer",
    "subject",
    "status",
    "attempts",
    "next_attempt_at",
    "lease_id",
    "lease_until",
    "last_error",
  ],
  "circles_auth.provider_erasure_receipts": [
    "receipt_fingerprint",
    "created_at",
    "upstream_unavailable",
  ],
  "circles_auth.security_authorities": [
    "account_fingerprint",
    "generation",
    "intent_id",
    "pending_until",
  ],
  "circles_identity.google_subjects": [
    "issuer",
    "subject",
    "user_id",
    "created_at",
  ],
  "circles_publish.commentWriteReceipts": [
    "actorId",
    "operationId",
    "payloadHash",
    "parentId",
    "contentId",
    "createdAt",
  ],
  "circles_publish.messageWriteReceipts": [
    "actorId",
    "operationId",
    "payloadHash",
    "parentId",
    "contentId",
    "createdAt",
  ],

  ...Object.fromEntries(
    Object.entries(REQUIRED_APPLICATION_COLUMNS).map(([table, columns]) => [
      `circles_app.${table}`,
      columns,
    ]),
  ),
  "circles_stories.stories": [
    "id",
    "authorId",
    "circleId",
    "operationId",
    "payloadHash",
    "text",
    "media",
    "mediaType",
    "createdAt",
    "expiresAt",
    "deletedAt",
    "space",
  ],
  "circles_stories.story_views": ["storyId", "viewerId", "watchedAt"],
  "circles_publish.postPublishReceipts": [
    "actorId",
    "operationId",
    "payloadHash",
    "postId",
    "createdAt",
  ],
  "circles_publish.mediaObjects": ["key", "bytes", "createdAt"],
  "circles_publish.circlePrompts": [
    "circleId",
    "body",
    "updatedBy",
    "updatedAt",
  ],
  "circles_publish.promptPosts": ["postId", "circleId", "promptBody"],
});

// These identifiers are reviewed source, not caller input. Unexpected additive columns do not
// hide absence of any mandatory relation/column. Exact shapes remain the recovery gate's job.
const values = Object.entries(REQUIRED_PRIVATE_COLUMNS)
  .flatMap(([relation, columns]) => {
    const [schema, table] = relation.split(".");
    return columns.map((column) => `('${schema}', '${table}', '${column}')`);
  })
  .join(",\n");
export const MANDATORY_COLUMNS_READINESS_SQL = `NOT EXISTS (
  WITH expected(schema_name, table_name, column_name) AS (VALUES ${values})
  SELECT 1 FROM expected
  LEFT JOIN pg_catalog.pg_namespace AS n ON n.nspname = expected.schema_name
  LEFT JOIN pg_catalog.pg_class AS r ON r.relnamespace = n.oid AND r.relname = expected.table_name AND r.relkind = 'r'
  LEFT JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid AND a.attname = expected.column_name AND a.attnum > 0 AND NOT a.attisdropped
  WHERE a.attnum IS NULL OR NOT r.relrowsecurity
    OR NOT pg_catalog.has_schema_privilege(current_user, n.oid, 'USAGE')
    OR NOT pg_catalog.has_table_privilege(current_user, r.oid, 'SELECT')
)`;
