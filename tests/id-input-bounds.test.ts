import { describe, expect, it } from "vitest";
import { id as safetyId } from "../server/safety-router";
import { id as socialId } from "../server/social-router";
import { idInput as liveIdInput } from "../server/live-schemas";
import { DATABASE_ID_MAX } from "../shared/limits";

// A Postgres `integer` column cannot hold a value above 2^31-1. Before the ids
// were bounded, a tampered cursor or id reached the driver, which raised, and
// the client got a 500 carrying the raw "Failed query" text instead of a 400.
// Authentication runs before input parsing, so these assert the schemas
// directly rather than through a caller.

const OVERFLOW = DATABASE_ID_MAX + 1;

describe("id inputs are bounded by the database integer range", () => {
  it("rejects an id above int32", () => {
    expect(socialId.safeParse(OVERFLOW).success).toBe(false);
    expect(safetyId.safeParse(OVERFLOW).success).toBe(false);
    expect(liveIdInput.safeParse({ streamId: OVERFLOW }).success).toBe(false);
  });

  it("still accepts the largest valid id, so the bound is not too tight", () => {
    expect(socialId.safeParse(DATABASE_ID_MAX).success).toBe(true);
    expect(safetyId.safeParse(DATABASE_ID_MAX).success).toBe(true);
    expect(liveIdInput.safeParse({ streamId: DATABASE_ID_MAX }).success).toBe(
      true,
    );
  });

  it("still rejects zero and negative ids", () => {
    expect(socialId.safeParse(0).success).toBe(false);
    expect(socialId.safeParse(-1).success).toBe(false);
  });
});
