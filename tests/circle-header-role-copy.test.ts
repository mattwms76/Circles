import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";

const header = readFileSync(
  "components/circle-screen/circle-header.tsx",
  "utf8",
);

describe("circle header role line", () => {
  it("uses one catalog key per role instead of English fragments built in code", () => {
    expect(header).not.toContain('"the owner"');
    expect(header).not.toContain("`a ${group.role}`");
    for (const key of [
      "youreOwner",
      "youreModerator",
      "youreMember",
    ] as const) {
      expect(header).toContain(`circle.${key}`);
      expect(en.circle[key]).toBeTruthy();
      expect(es.circle[key]).toBeTruthy();
    }
  });
});
