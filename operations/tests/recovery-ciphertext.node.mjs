import { test } from "node:test";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createCipheriv, createHash } from "node:crypto";
import {
  exportCiphertextPackage,
  importCiphertextPackage,
  validateCiphertextArchive,
  validateReferenceSnapshot,
  referenceDigest,
  collectCiphertextSnapshot,
  REFERENCE_SOURCES,
  withIsolatedContinuityPostgres,
} from "../../scripts/recovery-ciphertext.mjs";

const key = "social-encrypted/7/123e4567-e89b-42d3-a456-426614174001.jpg.enc";
const snapshot = () => ({
  format: "circles-media-reference-snapshot-v1",
  origin: null,
  uploads: [
    {
      id: 10,
      user_id: 7,
      storage_key: key,
      url: `/media/${key}`,
      mime_type: "image/jpeg",
      bytes: 3,
    },
  ],
  references: [
    {
      schema: "circles_stories",
      table: "stories",
      column: "media",
      row_id: 91,
      storage_key: key,
      url: `/media/${key}`,
    },
  ],
});
const material = {
  format: "circles-media-key-material-v1",
  dedicated: "dedicated-synthetic-key-".repeat(3),
  legacy_session: "legacy-synthetic-session-".repeat(3),
};
function sealed(which = "dedicated") {
  const derived =
    which === "dedicated"
      ? createHash("sha256").update(material.dedicated).digest()
      : createHash("sha256")
          .update(material.legacy_session)
          .update("circles-media-v1")
          .digest();
  const iv = Buffer.alloc(12, 42);
  const cipher = createCipheriv("aes-256-gcm", derived, iv);
  const frame = Buffer.concat([
    Buffer.from("CIRMED01"),
    iv,
    Buffer.alloc(16),
    cipher.update(Buffer.from([1, 2, 3])),
    cipher.final(),
  ]);
  cipher.getAuthTag().copy(frame, 20);
  derived.fill(0);
  return frame;
}
async function fixture(operation) {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "circles-ciphertext-test-"),
  );
  try {
    const source = path.join(root, "objects");
    await fs.mkdir(path.dirname(path.join(source, key)), {
      recursive: true,
      mode: 0o700,
    });
    await fs.writeFile(path.join(source, key), sealed(), { mode: 0o600 });
    const identity = path.join(root, "identity.agekey");
    execFileSync("age-keygen", ["-o", identity], {
      stdio: "ignore",
      timeout: 5000,
    });
    await fs.chmod(identity, 0o600);
    const recipient = execFileSync("age-keygen", ["-y", identity], {
      encoding: "utf8",
      timeout: 5000,
    }).trim();
    const recipientFile = path.join(root, "recipient");
    await fs.writeFile(recipientFile, recipient, { mode: 0o600 });
    const keyFile = path.join(root, "keys.json");
    await fs.writeFile(keyFile, JSON.stringify(material), { mode: 0o600 });
    const archiveFile = path.join(root, "media.age");
    await operation({
      root,
      source,
      identity,
      recipientFile,
      keyFile,
      archiveFile,
    });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

test("actual age package and disposable PostgreSQL 16/17 restore original ciphertext keys and reference tuples", async () => {
  await fixture(
    async ({ source, identity, recipientFile, keyFile, archiveFile }) => {
      const report = await exportCiphertextPackage({
        snapshot: snapshot(),
        sourceDirectory: source,
        keyMaterialFile: keyFile,
        recipientFile,
        outputFile: archiveFile,
      });
      assert.equal(report.ciphertext_only, true);
      const output = await fs.readFile(archiveFile);
      assert.equal(output.subarray(0, 21).toString(), "age-encryption.org/v1");
      assert.equal(output.includes(Buffer.from(material.dedicated)), false);
      for (const pgMajor of [16, 17]) {
        const result = await importCiphertextPackage({
          archiveFile,
          identityFile: identity,
          pgMajor,
        });
        assert.equal(result.isolated_pg_major, pgMajor);
        assert.equal(result.restored_objects, 1);
        assert.equal(result.restored_references, 1);
        assert.equal(result.keys_authenticated, true);
        assert.equal(result.target_destroyed_on_return, true);
      }
    },
  );
});

test("missing objects, extra keys, symlinks and wrong material fail closed without output", async () => {
  await fixture(
    async ({ root, source, recipientFile, keyFile, archiveFile }) => {
      const exportIt = () =>
        exportCiphertextPackage({
          snapshot: snapshot(),
          sourceDirectory: source,
          keyMaterialFile: keyFile,
          recipientFile,
          outputFile: archiveFile,
        });
      const object = path.join(source, key);
      const original = await fs.readFile(object);
      await fs.unlink(object);
      await assert.rejects(exportIt, /ciphertext_object_inventory_mismatch/);
      await fs.writeFile(object, original, { mode: 0o600 });
      await fs.writeFile(path.join(source, "extra"), original, { mode: 0o600 });
      await assert.rejects(exportIt, /ciphertext_source_invalid/);
      await fs.unlink(path.join(source, "extra"));
      await fs.unlink(object);
      await fs.symlink(keyFile, object);
      await assert.rejects(exportIt, /ciphertext_source_invalid/);
      await fs.unlink(object);
      await fs.writeFile(object, original, { mode: 0o600 });
      await fs.writeFile(
        keyFile,
        JSON.stringify({
          ...material,
          dedicated: "incorrect-synthetic-key-".repeat(3),
          legacy_session: null,
        }),
        { mode: 0o600 },
      );
      await assert.rejects(exportIt, /ciphertext_key_integrity_failed/);
      await assert.rejects(fs.stat(archiveFile));
      assert.deepEqual((await fs.readdir(root)).sort(), [
        "identity.agekey",
        "keys.json",
        "objects",
        "recipient",
      ]);
    },
  );
});

test("archive rejects altered references, duplicate/extra object keys, corrupted ciphertext and unsafe path", async () => {
  await fixture(
    async ({ source, identity, recipientFile, keyFile, archiveFile }) => {
      await exportCiphertextPackage({
        snapshot: snapshot(),
        sourceDirectory: source,
        keyMaterialFile: keyFile,
        recipientFile,
        outputFile: archiveFile,
      });
      const plain = execFileSync("age", ["-d", "-i", identity, archiveFile], {
        maxBuffer: 4 * 1024 * 1024,
        timeout: 5000,
      });
      try {
        const original = JSON.parse(plain.toString());
        assert.equal(
          validateCiphertextArchive(original).format,
          "circles-all-account-ciphertext-v1",
        );
        const altered = structuredClone(original);
        altered.snapshot.references[0].row_id = 92;
        assert.throws(
          () => validateCiphertextArchive(altered),
          /ciphertext_reference_integrity_failed/,
        );
        const corrupt = structuredClone(original);
        corrupt.objects[0].ciphertext_b64 = sealed("legacy").toString("base64");
        assert.throws(
          () => validateCiphertextArchive(corrupt),
          /ciphertext_object_integrity_failed/,
        );
        const duplicate = structuredClone(original);
        duplicate.objects.push(duplicate.objects[0]);
        assert.throws(
          () => validateCiphertextArchive(duplicate),
          /ciphertext_reference_integrity_failed/,
        );
        const unsafe = structuredClone(original);
        unsafe.objects[0].storage_key = "../escape";
        assert.throws(
          () => validateCiphertextArchive(unsafe),
          /ciphertext_archive_invalid/,
        );
        const forged = structuredClone(original);
        forged.key_material.dedicated = "forged-key-".repeat(5);
        assert.throws(
          () => validateCiphertextArchive(forged),
          /ciphertext_key_integrity_failed/,
        );
        const extra = structuredClone(original);
        extra.key_material.arbitrary_key = "not-allowed";
        assert.throws(
          () => validateCiphertextArchive(extra),
          /key_material_invalid/,
        );
      } finally {
        plain.fill(0);
      }
    },
  );
});

test("snapshot collects actual PostgreSQL metadata with physical Story refs and catches orphan refs", async () => {
  await withIsolatedContinuityPostgres(17, async (client) => {
    await client.query(
      'CREATE SCHEMA circles_app; CREATE SCHEMA circles_stories; CREATE TABLE circles_app."socialUploads" (id integer PRIMARY KEY,"userId" integer,"storageKey" text,url text,"mimeType" text,bytes integer)',
    );
    const grouped = new Map();
    for (const [schema, table, pk, column] of REFERENCE_SOURCES) {
      const id = `${schema}.${table}`;
      const value = grouped.get(id) ?? { schema, table, pk, columns: [] };
      value.columns.push(column);
      grouped.set(id, value);
    }
    for (const { schema, table, pk, columns } of grouped.values())
      await client.query(
        `CREATE TABLE "${schema}"."${table}" ("${pk}" integer PRIMARY KEY,${columns.map((c) => `"${c}" text`).join(",")})`,
      );
    await client.query({
      text: 'INSERT INTO circles_app."socialUploads" VALUES($1,$2,$3,$4,$5,$6)',
      values: [10, 7, key, `/media/${key}`, "image/jpeg", 3],
    });
    await client.query({
      text: "INSERT INTO circles_stories.stories(id,media) VALUES($1,$2)",
      values: [91, `/media/${key}`],
    });
    // Supplied client adapter is test-only connection ownership; the actual queries run on PG.
    const adapter = {
      connect: async () => {},
      end: async () => {},
      query: (request) => client.query(request),
    };
    assert.deepEqual(
      await collectCiphertextSnapshot({ client: adapter }),
      snapshot(),
    );
    await client.query(
      "UPDATE circles_stories.stories SET media='/media/social-encrypted/7/123e4567-e89b-42d3-a456-426614174099.jpg.enc'",
    );
    await assert.rejects(
      collectCiphertextSnapshot({ client: adapter }),
      /snapshot_orphan_reference/,
    );
  });
});

test("snapshot validation denies arbitrary source identifiers and forged owner-key affinity", () => {
  assert.equal(referenceDigest(snapshot()).length, 64);
  const bad = snapshot();
  bad.uploads[0].user_id = 8;
  assert.throws(() => validateReferenceSnapshot(bad), /snapshot_invalid/);
  const foreign = snapshot();
  foreign.references[0].table = "users";
  assert.throws(
    () => validateReferenceSnapshot(foreign),
    /snapshot_reference_invalid/,
  );
  const duplicate = snapshot();
  duplicate.references.push(duplicate.references[0]);
  assert.throws(
    () => validateReferenceSnapshot(duplicate),
    /snapshot_reference_invalid/,
  );
});
