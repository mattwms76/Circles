import { defineConfig } from "drizzle-kit";

/**
 * Offline schema-artifact configuration. It intentionally has no database
 * credentials: generation is reviewed as an artifact and parent-controlled
 * Supabase apply_migration performs any real DDL execution.
 */
export default defineConfig({
  schema: [
    "./drizzle/schema.ts",
    "./drizzle/circle-invite-schema.ts",
    "./drizzle/live-schema.ts",
    "./drizzle/live-cleanup-schema.ts",
    "./drizzle/graduation-schema.ts",
    "./drizzle/session-schema.ts",
    "./drizzle/auth-lifecycle-schema.ts",
    "./drizzle/write-receipt-schema.ts",
    "./drizzle/post-publish-receipt-schema.ts",
    "./drizzle/stories-schema.ts",
    "./drizzle/media-upload-budget-schema.ts",
    "./drizzle/member-features-schema.ts",
    "./drizzle/activity-schema.ts",
    "./drizzle/moderation-schema.ts",
    "./drizzle/safety-schema.ts",
  ],
  out: "./drizzle/postgres",
  dialect: "postgresql",
  schemaFilter: [
    "circles_app",
    "circles_auth",
    "circles_identity",
    "circles_publish",
    "circles_stories",
    "circles_media",
  ],
});
