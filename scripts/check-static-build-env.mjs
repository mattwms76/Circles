#!/usr/bin/env node
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Presence-only gate. Never print credential names/values or load dotenv. */
export function staticBuildEnvironmentIsSafe(environment = process.env) {
  const forbidden =
    /^(?:CIRCLES_(?:SESSION_SECRET|MEDIA_ENCRYPTION_KEY|STORAGE_SECRET|STORAGE_ADMIN_SECRET|STORAGE_ACCESS_KEY|STORAGE_SECRET_KEY)|(?:SUPABASE|DRIZZLE)_DATABASE_URL|DATABASE_URL|SUPABASE_(?:SERVICE_ROLE_KEY|SECRET_KEY)|LIVEKIT_API_(?:KEY|SECRET)|TURN_SHARED_SECRET|CLOUDFLARE_TURN_KEY_API_TOKEN)$/;
  return !Object.entries(environment).some(
    ([name, value]) =>
      forbidden.test(name) && typeof value === "string" && value.length > 0,
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  if (!staticBuildEnvironmentIsSafe()) {
    process.stderr.write(
      "Static build requires a public-only environment; remove server credentials.\n",
    );
    process.exitCode = 1;
  }
}
