import { defineConfig } from "drizzle-kit";

/**
 * Offline schema-artifact configuration. It intentionally has no database
 * credentials: generation is reviewed as an artifact and parent-controlled
 * Supabase apply_migration performs any real DDL execution.
 */
export default defineConfig({
  schema: [
    "./drizzle/schema.ts",
    "./drizzle/live-schema.ts",
    "./drizzle/graduation-schema.ts",
    "./drizzle/session-schema.ts",
    "./drizzle/activity-schema.ts",
    "./drizzle/moderation-schema.ts",
    "./drizzle/safety-schema.ts",
    "./drizzle/circle-events-schema.ts",
    "./drizzle/circle-invite-tokens-schema.ts",
    "./drizzle/comment-client-ids-schema.ts",
    "./drizzle/conversation-mutes-schema.ts",
    "./drizzle/member-totp-schema.ts",
    "./drizzle/message-extras-schema.ts",
    "./drizzle/post-extra-media-schema.ts",
    "./drizzle/post-media-alts-schema.ts",
  ],
  out: "./drizzle/postgres",
  dialect: "postgresql",
  schemaFilter: "circles_app",
});
