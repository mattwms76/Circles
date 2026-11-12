import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "../..");
function run(args) {
  return spawnSync(
    process.execPath,
    ["scripts/generate-app-login-verifier.mjs", ...args],
    {
      cwd: root,
      env: { PATH: process.env.PATH, HOME: tmpdir() },
      encoding: "utf8",
      timeout: 30_000,
    },
  );
}
function temporary(operation) {
  const directory = mkdtempSync(join(tmpdir(), "circles-login-helper-test-"));
  try {
    operation(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("offline generator writes a verifiable SCRAM payload and URL to separate private files, never stdout", () => {
  temporary((directory) => {
    const output = join(directory, "private");
    const result = run([
      "--output-dir",
      output,
      "--host",
      "127.0.0.1",
      "--port",
      "54399",
    ]);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
    assert.equal(statSync(output).mode & 0o777, 0o700);
    for (const name of ["verifier.sql", "connection.txt"]) {
      assert.equal(statSync(join(output, name)).mode & 0o777, 0o600);
    }
    const connection = new URL(
      readFileSync(join(output, "connection.txt"), "utf8").trim(),
    );
    const payload = readFileSync(join(output, "verifier.sql"), "utf8");
    assert.equal(connection.username, "circles_app_login");
    assert.equal(connection.password.length, 64);
    assert.ok(!payload.includes(connection.password));
    const match = payload.match(
      /SCRAM-SHA-256\$32768:([^$']+)\$([^:']+):([^']+)/,
    );
    assert.ok(Boolean(match));
    const salted = pbkdf2Sync(
      connection.password,
      Buffer.from(match[1], "base64"),
      32768,
      32,
      "sha256",
    );
    const client = createHmac("sha256", salted).update("Client Key").digest();
    assert.ok(
      createHash("sha256").update(client).digest("base64") === match[2],
    );
    assert.ok(
      createHmac("sha256", salted).update("Server Key").digest("base64") ===
        match[3],
    );
  });
});

test("generator refuses credential overwrite and preserves existing files", () => {
  temporary((directory) => {
    const sentinel = join(directory, "connection.txt");
    writeFileSync(sentinel, "synthetic-sentinel\n", { mode: 0o600 });
    const result = run([
      "--output-dir",
      directory,
      "--host",
      "127.0.0.1",
      "--port",
      "54399",
    ]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(sentinel, "utf8"), "synthetic-sentinel\n");
  });
});

test("invalid target and argument errors never echo supplied values", () => {
  temporary((directory) => {
    const sensitive = "synthetic-private-invalid-value";
    for (const args of [
      [
        "--output-dir",
        join(directory, "bad"),
        "--host",
        sensitive,
        "--port",
        "5432",
      ],
      ["--unexpected", sensitive],
      [
        "--output-dir",
        join(directory, "bad"),
        "--host",
        "127.0.0.1",
        "--port",
        "0",
      ],
    ]) {
      const result = run(args);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.ok(!result.stderr.includes(sensitive));
    }
  });
});
