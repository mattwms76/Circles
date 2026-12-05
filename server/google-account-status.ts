import { sql } from "drizzle-orm";
import type { GoogleAccountStatus } from "../shared/auth-lifecycle";
import { authDatabase, authRows } from "./_core/security-order";
import { getGoogleAuthStatus } from "./_core/google-auth";
export async function getGoogleAccountStatus(
  userId: number,
): Promise<GoogleAccountStatus> {
  const availability = await getGoogleAuthStatus();
  try {
    const db = await authDatabase();
    const rows = await authRows<{ one: number }>(
      db,
      sql`SELECT 1 AS one FROM circles_identity.google_subjects WHERE user_id=${userId} LIMIT 1`,
    );
    return {
      availability,
      linked: rows.length > 0,
      erasureCapability: "unavailable",
    };
  } catch {
    return {
      availability: {
        ...availability,
        ready: false,
        reason: availability.enabled ? "schema" : "disabled",
      },
      linked: null,
      erasureCapability: "unavailable",
    };
  }
}
