import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { moduleFamilySource } from "./helpers/social-source";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

const feed = read("../server/social-feed.ts");
const circles = moduleFamilySource("social-circles");
const profiles = read("../server/social-profiles.ts");
const liveHandlers = read("../server/live-handlers-lifecycle.ts");

function section(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex);
  if (startIndex < 0 || endIndex < 0) {
    throw new Error(`Section unavailable: ${start}`);
  }
  return source.slice(startIndex, endIndex);
}

describe("user search wildcards are escaped before LIKE/ILIKE", () => {
  it("the shared escape helper escapes backslash, percent and underscore", async () => {
    const { escapeSearchLikePattern } = await import("../server/social-core");
    expect(escapeSearchLikePattern("50%_off\\x")).toBe("50\\%\\_off\\\\x");
    expect(escapeSearchLikePattern("plain title")).toBe("plain title");
  });

  it("the feed helper delegates to the shared helper", () => {
    const helper = section(
      feed,
      "export function escapePostSearchLikePattern",
      "export async function collectEligibleFeedPostIds",
    );
    expect(helper).toContain("escapeSearchLikePattern(value)");
  });

  it("circle directory search escapes the needle", () => {
    expect(
      circles.match(
        /`%\$\{escapeSearchLikePattern\(filters\.search\.trim\(\)\)\}%`/g,
      ),
    ).toHaveLength(2);
  });

  it("profile directory search escapes the term", () => {
    // listProfilesPage backs the live social.profilesPage procedure.
    const directory = section(
      profiles,
      "export async function listProfilesPage(",
      "export async function updateProfile(",
    );
    expect(directory).toContain(
      "const searchNeedle = term ? `%${escapeSearchLikePattern(term)}%` : null;",
    );
    expect(
      directory.match(
        /candidate\.(?:name|handle) ILIKE \$\{searchNeedle\}::text/g,
      ),
    ).toHaveLength(2);
    // No other LIKE needle is built from the raw search term.
    expect(directory).not.toContain("`%${term}%`");
    expect(profiles).not.toMatch(/I?LIKE[^\n]*\$\{term\}/i);
  });

  it("live discovery search escapes the title needle", () => {
    // The list handler lives in live-handlers-lifecycle.ts since the 2 Dec 2026 split.
    expect(liveHandlers).toContain("escapeSearchLikePattern(search)");
    expect(liveHandlers).not.toContain("ilike(streams.title, `%${search}%`)");
  });
});
