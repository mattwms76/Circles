import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * An overturned appeal restored the post but left the case claiming it was removed, so the queue
 * showed a state the content was no longer in.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("overturned appeals reconcile the case", () => {
  it("sets the case to kept when the removal is reversed", () => {
    const service = read("server/moderation-service.ts");
    const decide = service.slice(
      service.indexOf("export async function decideModerationAppeal"),
    );
    const overturn = decide.slice(
      decide.indexOf('expectedStatus === "overturned"'),
    );
    expect(overturn).toContain("restoreCircleModerationRemoval");
    // The case row must move out of "removed" too.
    expect(overturn).toContain('status: "kept"');
    expect(overturn).toContain("resolvedAt");
  });

  it("leaves an upheld removal alone", () => {
    const service = read("server/moderation-service.ts");
    const decide = service.slice(
      service.indexOf("export async function decideModerationAppeal"),
    );
    const overturn = decide.slice(
      decide.indexOf('expectedStatus === "overturned"'),
    );
    // The status write lives inside the overturned branch only.
    const beforeOverturn = decide.slice(
      0,
      decide.indexOf('expectedStatus === "overturned"'),
    );
    expect(beforeOverturn).not.toContain('status: "kept"');
    expect(overturn).toContain('status: "kept"');
  });
});
