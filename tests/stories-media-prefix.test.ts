import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { managedSocialMediaUrlForKey } from "../shared/media";

/**
 * The stories media check has two shapes across the migration series: 0033 installs
 * the earlier storage prefix and the owner-approved prefix rewrite (0047)
 * changes it to /media/, which is what the app writes.
 *
 * Readiness used to pin only the /media/ form, so a database with 0033 applied and
 * 0047 still pending reported false. A present schema with false readiness is treated
 * as an error on purpose, so server/story-media-references.ts threw
 * "Stories reference contract is unavailable" from inside every media authorization
 * and every deletion of a post holding managed media. Both halves are pinned here.
 *
 * 0033 is deliberately left byte-identical: it is a hash-pinned artifact awaiting
 * owner approval, and 0047 exists to perform the rewrite.
 */

const migration = readFileSync(
  new URL("../operations/migrations/0033_circles_stories.sql", import.meta.url),
  "utf8",
);
const rewrite = readFileSync(
  new URL(
    "../operations/migrations/0047_circles_media_prefix.sql",
    import.meta.url,
  ),
  "utf8",
);
const readiness = readFileSync(
  new URL("../server/stories-readiness.ts", import.meta.url),
  "utf8",
);
const references = readFileSync(
  new URL("../server/story-media-references.ts", import.meta.url),
  "utf8",
);

describe("the app writes a prefix the migrated schema accepts", () => {
  it("writes /media/, which is what the prefix rewrite produces", () => {
    const key =
      "social-encrypted/7/8f14e45f-ceea-467f-a9c2-1c3a9d0b1f11.jpg.enc";
    expect(managedSocialMediaUrlForKey(key)).toBe(`/media/${key}`);
    // 0033 installs the earlier prefix; 0047 rewrites it in place.
    expect(migration).toContain("stories_media_check");
    expect(migration).not.toContain("/media/social-encrypted/");
    expect(rewrite).toContain("stories_media_check");
    expect(rewrite).toContain("/media/social-encrypted/");
  });
});

describe("readiness admits both shapes, because 0047 is applied separately", () => {
  it("accepts the earlier prefix and the current expression", () => {
    expect(readiness).toContain("/[a-z]+-storage/");
    expect(readiness).toContain("/media/social-encrypted/");
  });

  it("does not pin the media check to one shape in the exact-match table", () => {
    const table = readiness.slice(
      readiness.indexOf("expected_constraints"),
      readiness.indexOf("expected_indexes"),
    );
    expect(table).not.toContain("stories_media_check");
    expect(readiness).toContain("conname = 'stories_media_check'");
  });

  it("still requires the constraint to exist and be validated", () => {
    // Tolerance is about the prefix, not about skipping the check.
    expect(readiness).toContain(
      "JOIN pg_catalog.pg_constraint c ON c.conrelid = r.oid AND c.conname = 'stories_media_check'",
    );
    expect(readiness).toContain("WHERE c.convalidated");
  });

  it("is the contract whose false result becomes a throw, which is why it matters", () => {
    expect(references).toContain(
      'throw new Error("Stories reference contract is unavailable")',
    );
  });
});
