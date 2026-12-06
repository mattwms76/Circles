import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ApprovedProductsFixtureCohort } from "./approved-products-source-fixture";

/** Offline synthetic source only: no production data, provider auth, or cron execution. */
export type SafetySourceCohort =
  | "source-b22-hold"
  | "source-b22-before-0060"
  | "source-b22-before-0058"
  | ApprovedProductsFixtureCohort;

const FIXTURE_SHA256 =
  "50c3a8c6c201a958b53d0592473b18b758e0e3875f689d9a66f80db5c9a27395";
const PROVENANCE_SHA256 =
  "1ca5eb498045c0658031a8463a2aaf0aa0534228038f928a32decf6354d6b05c";
const HOLD_BOUNDARY =
  "-- BEGIN UNMODIFIED b22 SOURCE operations/migrations/0060_circles_removed_content_hold.sql sha256=2bf3b660f6f7e74a1c8b137f76b9e43896c2963f65989296a5f48bdc5914cfbf\n";
const POSTER_BOUNDARY =
  "-- BEGIN UNMODIFIED b22 SOURCE operations/migrations/0058_circles_post_video_posters.sql sha256=5e7df33afb7f5c62d50acec528450c22ec83cb4ca0c46a7c26b32b6703754598\n";

export function safetySourceSql(cohort: SafetySourceCohort): string {
  const bytes = readFileSync(
    new URL("../fixtures/circles-source-b22afaf8-schema.sql", import.meta.url),
  );
  const provenanceBytes = readFileSync(
    new URL(
      "../fixtures/circles-source-b22afaf8-provenance.json",
      import.meta.url,
    ),
  );
  const provenance = JSON.parse(provenanceBytes.toString("utf8")) as {
    fixtureSha256: string;
    sourceCommit: string;
  };
  if (
    createHash("sha256").update(bytes).digest("hex") !== FIXTURE_SHA256 ||
    createHash("sha256").update(provenanceBytes).digest("hex") !==
      PROVENANCE_SHA256 ||
    provenance.fixtureSha256 !== FIXTURE_SHA256 ||
    provenance.sourceCommit !== "b22afaf8b0908afa7be2590e61d212f2cab58e0e"
  ) {
    throw new Error("Immutable b22 safety source fixture provenance mismatch");
  }
  const sql = bytes.toString("utf8");
  if (cohort === "source-b22-before-0058") {
    const posterBoundary = sql.indexOf(POSTER_BOUNDARY);
    if (
      posterBoundary < 0 ||
      sql.indexOf(POSTER_BOUNDARY, posterBoundary + 1) >= 0
    )
      throw new Error("Immutable source fixture has no unique0058 boundary");
    return sql.slice(0, posterBoundary);
  }
  const boundary = sql.indexOf(HOLD_BOUNDARY);
  if (boundary < 0 || sql.indexOf(HOLD_BOUNDARY, boundary + 1) >= 0)
    throw new Error("Immutable source fixture has no unique 0060 boundary");
  // Replay the unchanged source prefix; do not remove columns from an installed
  // successor or fabricate a weaker catalog. All 0060 markers/residue are absent.
  return cohort === "source-b22-before-0060" ? sql.slice(0, boundary) : sql;
}
