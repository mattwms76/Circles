import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cba02Runner = readFileSync(
  new URL("../e2e/cba02-upload-claim-race.runner.mjs", import.meta.url),
  "utf8",
);
const cba06Runner = readFileSync(
  new URL("../e2e/cba06-media-upload-budget.runner.mjs", import.meta.url),
  "utf8",
);

function expectCurrentStoriesMigrations(runner: string) {
  const migrations = [
    "operations/migrations/0033_circles_stories.sql",
    "operations/migrations/0046_circles_block_cutoffs.sql",
    "operations/migrations/0047_circles_media_prefix.sql",
  ];
  const offsets = migrations.map((migration) => runner.indexOf(migration));

  expect(offsets[0]).toBeGreaterThan(-1);
  expect(offsets[1]).toBeGreaterThan(offsets[0]);
  expect(offsets[2]).toBeGreaterThan(offsets[1]);
}

describe("CBA disposable Stories readiness fixtures", () => {
  it("applies the current Stories reference migrations in CBA-02 order", () => {
    expectCurrentStoriesMigrations(cba02Runner);
  });

  it("applies the current Stories reference migrations in CBA-06 order", () => {
    expectCurrentStoriesMigrations(cba06Runner);
  });
});
