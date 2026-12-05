const SYNTHETIC_JWT =
  "synthetic-release-signing-material-never-a-provider-or-production-secret";
/** Fixture guard only; never imported by production request/authentication code. */
export function assertReleaseFixtureEnvironment(environment = process.env) {
  if (
    environment.NODE_ENV !== "test" ||
    environment.CIRCLES_DISABLE_DOTENV !== "1" ||
    environment.EXPO_NO_DOTENV !== "1" ||
    environment.JWT_SECRET !== SYNTHETIC_JWT ||
    environment.CIRCLES_APP_ID !== "circles-release-synthetic"
  )
    throw new Error("release_fixture_requires_stripped_synthetic_runner");
  for (const [name, value] of Object.entries(environment)) {
    if (!value) continue;
    if (
      (/(?:DATABASE|DSN|PASSWORD|SECRET|TOKEN|API_KEY|PRIVATE_KEY)/i.test(
        name,
      ) &&
        name !== "JWT_SECRET") ||
      /^(?:SUPABASE|TURN|LIVEKIT|FORGE|RESEND|GOOGLE)_/.test(name) ||
      /CIRCLES_(?:GOOGLE|EMAIL|AGE|STORAGE|MEDIA|SESSION)_/.test(name)
    )
      throw new Error("release_fixture_rejects_inherited_configuration");
  }
}
