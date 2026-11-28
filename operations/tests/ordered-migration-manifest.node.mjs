import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const ROOT = resolve(import.meta.dirname, "../..");
const DIR = join(ROOT, "operations/migrations");
const MANIFEST_PATH = join(DIR, "ordered-rollout-manifest.json");

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const onDisk = readdirSync(DIR)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const sha256 = (file) =>
  createHash("sha256")
    .update(readFileSync(join(DIR, file)))
    .digest("hex");

test("the manifest lists every migration on disk, exactly once", () => {
  const listed = manifest.migrations.map((entry) => entry.file);
  assert.deepEqual([...listed].sort(), onDisk);
  assert.equal(new Set(listed).size, listed.length);
});

test("sequences are contiguous and the order is the apply order", () => {
  manifest.migrations.forEach((entry, index) => {
    assert.equal(
      entry.sequence,
      index + 1,
      `${entry.file} has sequence ${entry.sequence}`,
    );
  });
});

test("every manifest hash matches the file it names", () => {
  for (const entry of manifest.migrations) {
    assert.equal(
      entry.sha256,
      sha256(entry.file),
      `${entry.file} changed without updating the manifest`,
    );
  }
});

test("a new migration must be added to the manifest", () => {
  // This is the guard: adding a .sql file without a manifest entry fails here
  // rather than silently changing the apply order.
  for (const file of onDisk) {
    assert.ok(
      manifest.migrations.some((entry) => entry.file === file),
      `${file} is not in ordered-rollout-manifest.json`,
    );
  }
});

test("duplicate numeric prefixes are declared, and the order is not alphabetical luck", () => {
  const counts = new Map();
  for (const file of onDisk) {
    const prefix = file.slice(0, 4);
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  const duplicates = [...counts]
    .filter(([, count]) => count > 1)
    .map(([prefix]) => prefix);
  const declared = Object.keys(manifest.duplicate_prefix_notes ?? {});

  // A new duplicate prefix has to be acknowledged in the manifest, so nobody
  // discovers it during a rebuild.
  assert.deepEqual(duplicates.sort(), declared.sort());

  // For each declared duplicate, the manifest order must be explicit rather
  // than whatever readdir happens to return.
  for (const prefix of duplicates) {
    const inOrder = manifest.migrations
      .filter((entry) => entry.file.startsWith(prefix))
      .map((entry) => entry.file);
    assert.ok(inOrder.length > 1);
    assert.deepEqual(
      inOrder,
      [...inOrder].sort(),
      `${prefix} entries are not in a stable order`,
    );
  }
});
