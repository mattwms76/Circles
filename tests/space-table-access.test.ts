import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Backstop for the Teen/Adult space rule at the data layer. Any server module that reads or
 * writes a table holding user-visible content must either build its queries with the shared
 * space helpers (server/age-space.ts, server/age-gate.ts) or be listed here with the reason it
 * is safe. A new module that touches these tables without either fails this test, so the
 * separation cannot silently drift as the app grows.
 */

/** Drizzle export names of tables whose rows people can see or message each other through. */
const USER_VISIBLE_TABLES = [
  "posts",
  "comments",
  "messages",
  "conversations",
  "conversationParticipants",
  "streams",
  "profiles",
  "circles",
  "memberships",
  "follows",
  "stories",
  "storyViews",
  "activityItems",
];

/** Modules reviewed as safe without the helpers. The reason must say why. */
const REVIEWED_WITHOUT_HELPERS: Record<string, string> = {
  "server/account-data-registry.ts":
    "The data-export registry reads only the signed-in person's own rows, filtered by their user id.",
  "server/activity-events.ts":
    "Writes notifications addressed to a specific recipient; recipients are chosen by callers that already apply the space helpers.",
  "server/live-stream-ending.ts":
    "Ends streams by id for callers (safety actions, circle deletion) that already authorised the stream set; it only updates status/leases and notifies the host and active viewers, returning no content.",
  "server/livekit-webhook.ts":
    "Signature-verified SFU departure events only end a stream or mark a viewer left, by stream id, user id and generation; no content is returned.",
  "server/media-upload-attachments.ts":
    "Checks whether a storage key is referenced anywhere; returns a boolean, never content.",
  "server/removed-content-purge.ts":
    "System retention job: deletes posts by id whose takedown hold has ended; it returns only counts, never content, and serves no viewer.",
  "server/removed-content-hold.ts":
    "Lifecycle guard invoked after author/moderator/platform authority: locks one post by exact target id and selects only its id, returning no viewer content. Fresh catalog inspection is metadata-only.",
  "server/circle-digest.ts":
    "Weekly maintenance mail only includes circles the recipient already belongs to. Membership admission already enforced the age space, and the job returns send counts rather than a viewer feed.",
  "server/social-circles-home.ts":
    "Every path first calls lockCircleAccessForProtectedRead/Mutation (social-core), which asserts the circle is in the viewer's age space; the pinned post is mapped by postOutputWithDb, which checks author visibility and circle space.",
};

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(dir, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(dir, entry.name)]
        : [],
  );
}

function importedDrizzleNames(source: string): Set<string> {
  const names = new Set<string>();
  const pattern =
    /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]*drizzle[^"]*)"/g;
  for (const match of source.matchAll(pattern)) {
    for (const part of match[1]!.split(",")) {
      const name = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]!;
      if (name) names.add(name);
    }
  }
  return names;
}

const usesSpaceHelpers = (source: string) =>
  /from\s+"(\.\/|\.\.\/)(age-space|age-gate)"/.test(source);

describe("server modules touching user-visible tables use the space helpers", () => {
  const files = walk("server").filter(
    (file) => !file.endsWith("age-space.ts") && !file.endsWith("age-gate.ts"),
  );

  it("scans the server directory", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("flags every module that skips both the helpers and the reviewed list", () => {
    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const touched = USER_VISIBLE_TABLES.filter((table) =>
        importedDrizzleNames(source).has(table),
      );
      if (touched.length === 0) continue;
      if (usesSpaceHelpers(source)) continue;
      if (file in REVIEWED_WITHOUT_HELPERS) continue;
      violations.push(
        `${file} reads ${touched.join(", ")} without age-space helpers`,
      );
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("keeps the reviewed list honest: no entry may be stale or already using helpers", () => {
    for (const [file, reason] of Object.entries(REVIEWED_WITHOUT_HELPERS)) {
      const source = readFileSync(file, "utf8");
      expect(reason.length).toBeGreaterThan(20);
      expect(
        USER_VISIBLE_TABLES.some((table) =>
          importedDrizzleNames(source).has(table),
        ),
        `${file} no longer touches user-visible tables; remove it from the list`,
      ).toBe(true);
      expect(
        usesSpaceHelpers(source),
        `${file} now uses the helpers; remove it from the list`,
      ).toBe(false);
    }
  });
});

it("keeps the hold lifecycle exception to one bounded ID-only post lock", () => {
  const source = readFileSync("server/removed-content-hold.ts", "utf8");
  expect(source.match(/\.from\(posts\)/g)).toHaveLength(1);
  expect(source).toMatch(
    /\.select\(\{ id: posts\.id \}\)\s*\.from\(posts\)\s*\.where\(eq\(posts\.id, targetId\)\)\s*\.limit\(1\)\s*\.for\("update"\)/,
  );
});
