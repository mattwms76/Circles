import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { managedSocialMediaUrlForKey } from "../shared/media";

/**
 * Regression for a silent, permanent upload-quota leak.
 *
 * Reclamation accepts a reservation only when
 * `managedSocialMediaUrlForKey(storageKey) === reservation.url`. That helper always
 * produces the /media/ prefix, so a reservation still holding the historical
 * /manus-storage/ spelling is rejected forever: its budget charge is never
 * released and its object is never deleted.
 *
 * 0047 rewrote the prefix on display columns but not on
 * circles_media."socialUploadReservations".url, so every pre-0047 uploader lost
 * headroom permanently. 0048 repairs those rows.
 */

const reservationsMigration = readFileSync(
  "operations/migrations/0048_circles_reservation_media_prefix.sql",
  "utf8",
);
const prefixMigration = readFileSync(
  "operations/migrations/0047_circles_media_prefix.sql",
  "utf8",
);

const KEY = "social-encrypted/12/8f14e45f-ceea-467f-a9c2-1c3a9d0b1f11.jpg.enc";
const CURRENT_URL = `/media/${KEY}`;
const LEGACY_URL = `/manus-storage/${KEY}`;

describe("upload reservation media prefix", () => {
  it("only accepts the current prefix, which is why a legacy row is rejected", () => {
    // The eligibility comparison in server/media-upload-reclamation.ts, reduced.
    const eligible = (url: string) => managedSocialMediaUrlForKey(KEY) === url;

    expect(eligible(CURRENT_URL)).toBe(true);
    expect(eligible(LEGACY_URL)).toBe(false);
  });

  it("rewrites the reservation url, which 0047 did not", () => {
    expect(prefixMigration).not.toContain("socialUploadReservations");
    expect(reservationsMigration).toContain(
      'UPDATE circles_media."socialUploadReservations"',
    );
    expect(reservationsMigration).toContain(
      "replace(url, '/manus-storage/', '/media/')",
    );
  });

  it("stays a pure prefix substitution so it is lossless and re-runnable", () => {
    const body = reservationsMigration.slice(
      reservationsMigration.indexOf(
        'UPDATE circles_media."socialUploadReservations"',
      ),
    );
    // Predicated on the legacy prefix, so a second run changes nothing.
    expect(body).toContain("WHERE url LIKE '/manus-storage/%'");
    // Nothing else about the row is touched: the charge, state and ownership stay.
    expect(body).not.toContain("socialUploadBudgets");
    expect(body).not.toContain("state =");
    expect(body).not.toContain("DELETE");
  });

  it("requires owner approval like every other prepared migration", () => {
    expect(reservationsMigration).toContain(
      "current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1'",
    );
  });
});
