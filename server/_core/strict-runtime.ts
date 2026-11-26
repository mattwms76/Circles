/**
 * Security controls that used to look only at NODE_ENV. A development process
 * pointed at the live Supabase project must arm the same checks as production:
 * boot configuration, TURN, the rate-limit table, maintenance jobs, and the
 * refusal of self-declared age.
 */
export function isSupabaseCloudDatabaseUrl(
  value: string | undefined,
): boolean {
  if (!value) return false;
  let host: string;
  try {
    host = new URL(value).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (
    host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com")
  );
}

export function securityControlsArmed(
  env: { NODE_ENV?: string; SUPABASE_DATABASE_URL?: string } = process.env,
): boolean {
  return (
    env.NODE_ENV === "production" ||
    isSupabaseCloudDatabaseUrl(env.SUPABASE_DATABASE_URL)
  );
}
