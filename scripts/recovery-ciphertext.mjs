#!/usr/bin/env node
/** Operator-owned continuity, not user export authority. No dotenv, provider or restore DSN. */
import fs, { constants as fsConstants } from "node:fs";
import { Buffer } from "node:buffer";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, createDecipheriv } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  ContinuitySafetyError,
  MAX_SINGLE_MEDIA_BYTES,
  MAX_MAX_OBJECTS,
  MAX_MAX_TOTAL_BYTES,
} from "./recovery-continuity.mjs";

import { buildCurrentRecoveryManifest } from "./check-current-recovery.mjs";

export const CIPHERTEXT_FORMAT = "circles-all-account-ciphertext-v1";
export const SNAPSHOT_FORMAT = "circles-media-reference-snapshot-v1";
export const FRAME_OVERHEAD = 36;
const MAX_REFERENCES = 100000;
const MAX_ARCHIVE_BYTES =
  Math.ceil(MAX_MAX_TOTAL_BYTES * 1.5) + 32 * 1024 * 1024;
const KEY =
  /^social-encrypted\/[1-9]\d*\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|webp|mp4)\.enc$/;
const SHA = /^[0-9a-f]{64}$/;
export const REFERENCE_SOURCES = Object.freeze([
  ["circles_app", "profiles", "id", "avatar"],
  ["circles_app", "profiles", "id", "cover"],
  ["circles_app", "circles", "id", "image"],
  ["circles_app", "posts", "id", "media"],
  ["circles_app", "postVideoPosters", "postId", "poster"],
  ["circles_app", "messages", "id", "media"],
  ["circles_app", "streams", "id", "thumbnail"],
  ["circles_app", "liveChat", "id", "avatar"],
  ["circles_stories", "stories", "id", "media"],
]);
const fail = (code) => {
  throw new ContinuitySafetyError(code);
};
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const canonical = (key) => `/media/${key}`;
const exact = (value, keys) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join("|") === [...keys].sort().join("|");
const positive = (v) => Number.isSafeInteger(v) && v > 0;

function trustedFile(filename, maxBytes) {
  if (typeof filename !== "string" || !path.isAbsolute(filename))
    fail("private_file_invalid");
  let stat;
  try {
    stat = fs.lstatSync(filename);
  } catch {
    fail("private_file_unavailable");
  }
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid() ||
    stat.mode & 0o077 ||
    stat.size < 1 ||
    stat.size > maxBytes
  )
    fail("private_file_invalid");
  return filename;
}
function privateDirectory(directory) {
  if (typeof directory !== "string" || !path.isAbsolute(directory))
    fail("private_directory_invalid");
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid() ||
    stat.mode & 0o077
  )
    fail("private_directory_invalid");
  return directory;
}
function jsonFile(filename, limit) {
  try {
    return JSON.parse(fs.readFileSync(trustedFile(filename, limit), "utf8"));
  } catch (error) {
    if (error instanceof ContinuitySafetyError) throw error;
    fail("private_json_invalid");
  }
}
function sourceIdentity(reference) {
  return `${reference.schema}.${reference.table}.${reference.column}.${reference.row_id}`;
}
function normalizedUrl(url, storageKey, trustedOrigin) {
  if (url === canonical(storageKey) || url === `/manus-storage/${storageKey}`)
    return true;
  if (typeof trustedOrigin !== "string") return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === trustedOrigin &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      [canonical(storageKey), `/manus-storage/${storageKey}`].includes(
        parsed.pathname,
      )
    );
  } catch {
    return false;
  }
}
export function validateReferenceSnapshot(snapshot) {
  if (
    !exact(snapshot, ["format", "origin", "uploads", "references"]) ||
    snapshot.format !== SNAPSHOT_FORMAT ||
    !Array.isArray(snapshot.uploads) ||
    !Array.isArray(snapshot.references)
  )
    fail("snapshot_invalid");
  if (snapshot.origin !== null) {
    try {
      const u = new URL(snapshot.origin);
      if (
        u.origin !== snapshot.origin ||
        u.username ||
        u.password ||
        !["http:", "https:"].includes(u.protocol)
      )
        fail("snapshot_origin_invalid");
    } catch {
      fail("snapshot_origin_invalid");
    }
  }
  if (
    snapshot.uploads.length > MAX_MAX_OBJECTS ||
    snapshot.references.length > MAX_REFERENCES
  )
    fail("snapshot_limit_exceeded");
  const keys = new Map();
  const ids = new Set();
  let bytes = 0;
  for (const upload of snapshot.uploads) {
    if (
      !exact(upload, [
        "id",
        "user_id",
        "storage_key",
        "url",
        "mime_type",
        "bytes",
      ]) ||
      !positive(upload.id) ||
      !positive(upload.user_id) ||
      !KEY.test(upload.storage_key) ||
      Number(upload.storage_key.split("/")[1]) !== upload.user_id ||
      !normalizedUrl(upload.url, upload.storage_key, snapshot.origin) ||
      !["image/jpeg", "image/png", "image/webp", "video/mp4"].includes(
        upload.mime_type,
      ) ||
      !positive(upload.bytes) ||
      upload.bytes > MAX_SINGLE_MEDIA_BYTES ||
      keys.has(upload.storage_key) ||
      ids.has(upload.id)
    )
      fail("snapshot_invalid");
    keys.set(upload.storage_key, upload);
    ids.add(upload.id);
    bytes += upload.bytes;
    if (bytes > MAX_MAX_TOTAL_BYTES) fail("snapshot_limit_exceeded");
  }
  const identities = new Set();
  for (const ref of snapshot.references) {
    if (
      !exact(ref, [
        "schema",
        "table",
        "column",
        "row_id",
        "storage_key",
        "url",
      ]) ||
      !positive(ref.row_id) ||
      !REFERENCE_SOURCES.some(
        ([schema, table, , column]) =>
          ref.schema === schema && ref.table === table && ref.column === column,
      ) ||
      !keys.has(ref.storage_key) ||
      !normalizedUrl(ref.url, ref.storage_key, snapshot.origin) ||
      identities.has(sourceIdentity(ref))
    )
      fail("snapshot_reference_invalid");
    identities.add(sourceIdentity(ref));
  }
  return snapshot;
}
export const referenceDigest = (snapshot) =>
  digest(JSON.stringify(validateReferenceSnapshot(snapshot)));

/** One repeatable-read snapshot, keyset pagination, no user text/DOB/session/key columns. */
export async function collectCiphertextSnapshot({
  client,
  origin = null,
} = {}) {
  if (!client) fail("snapshot_client_required");
  let connected = false;
  let failure;
  try {
    await client.connect();
    connected = true;
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(
      "SET LOCAL statement_timeout = '15s'; SET LOCAL lock_timeout = '2s'",
    );
    const uploads = [];
    let cursor = 0;
    while (true) {
      const result = await client.query({
        text: 'SELECT id, "userId" AS user_id, "storageKey" AS storage_key, url, "mimeType" AS mime_type, bytes FROM circles_app."socialUploads" WHERE id > $1 ORDER BY id LIMIT $2',
        values: [cursor, 100],
      });
      if (!Array.isArray(result.rows)) fail("snapshot_query_failed");
      if (!result.rows.length) break;
      uploads.push(...result.rows);
      if (uploads.length > MAX_MAX_OBJECTS) fail("snapshot_limit_exceeded");
      cursor = result.rows.at(-1).id;
      if (!positive(cursor)) fail("snapshot_query_failed");
    }
    const references = [];
    let scannedReferences = 0;
    const deadline = Date.now() + 60000;
    for (const [schema, table, primary, column] of REFERENCE_SOURCES) {
      let last = 0;
      while (true) {
        if (Date.now() > deadline) fail("snapshot_deadline_exceeded");
        // Fixed source identifiers only. No filter on deleted/held content: physical refs survive.
        const result = await client.query({
          text: `SELECT "${primary}" AS row_id, "${column}" AS url FROM "${schema}"."${table}" WHERE "${primary}" > $1 AND "${column}" LIKE '%social-encrypted/%' ORDER BY "${primary}" LIMIT 250`,
          values: [last],
        });
        if (!result.rows.length) break;
        scannedReferences += result.rows.length;
        if (scannedReferences > MAX_REFERENCES) fail("snapshot_limit_exceeded");
        last = result.rows.at(-1).row_id;
        if (!positive(last)) fail("snapshot_query_failed");
        for (const row of result.rows) {
          const upload = uploads.find((u) =>
            normalizedUrl(row.url, u.storage_key, origin),
          );
          if (upload)
            references.push({
              schema,
              table,
              column,
              row_id: row.row_id,
              storage_key: upload.storage_key,
              url: row.url,
            });
          else if (String(row.url).includes("social-encrypted/"))
            fail("snapshot_orphan_reference");
        }
        if (references.length > MAX_REFERENCES) fail("snapshot_limit_exceeded");
      }
    }
    const snapshot = validateReferenceSnapshot({
      format: SNAPSHOT_FORMAT,
      origin,
      uploads,
      references,
    });
    await client.query("COMMIT");
    return snapshot;
  } catch (error) {
    failure =
      error instanceof ContinuitySafetyError
        ? error
        : new ContinuitySafetyError("snapshot_query_failed");
    throw failure;
  } finally {
    if (connected) await client.query("ROLLBACK").catch(() => undefined);
    try {
      await client.end();
    } catch {
      if (!failure) fail("snapshot_cleanup_failed");
    }
  }
}

function deriveKeys(material) {
  if (
    !exact(material, ["format", "dedicated", "legacy_session"]) ||
    material.format !== "circles-media-key-material-v1"
  )
    fail("key_material_invalid");
  const keys = [];
  if (material.dedicated !== null) {
    const raw = material.dedicated;
    if (
      typeof raw !== "string" ||
      raw !== raw.trim() ||
      /[\x00-\x1f\x7f]/.test(raw) ||
      raw.length > 100000
    )
      fail("key_material_invalid");
    const decoded = Buffer.from(raw, "base64");
    const key =
      decoded.length === 32 &&
      decoded.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")
        ? decoded
        : raw.length >= 32
          ? createHash("sha256").update(raw).digest()
          : null;
    if (!key) fail("key_material_invalid");
    keys.push({ id: "dedicated", key });
  }
  if (material.legacy_session !== null) {
    if (
      typeof material.legacy_session !== "string" ||
      material.legacy_session.length < 32 ||
      material.legacy_session.length > 100000 ||
      /[\r\n\0]/.test(material.legacy_session)
    )
      fail("key_material_invalid");
    keys.push({
      id: "legacy",
      key: createHash("sha256")
        .update(material.legacy_session)
        .update("circles-media-v1")
        .digest(),
    });
  }
  if (!keys.length) fail("key_material_required");
  return keys;
}
/** Authenticate, measure and immediately zero the plaintext; never write or return it. */
function authenticateFrame(frame, bytes, keys) {
  if (
    frame.length !== bytes + FRAME_OVERHEAD ||
    frame.subarray(0, 8).toString("ascii") !== "CIRMED01"
  )
    fail("ciphertext_frame_invalid");
  for (const { id, key } of keys) {
    let plaintext;
    let tail;
    try {
      const cipher = createDecipheriv(
        "aes-256-gcm",
        key,
        frame.subarray(8, 20),
      );
      cipher.setAuthTag(frame.subarray(20, 36));
      plaintext = cipher.update(frame.subarray(36));
      tail = cipher.final();
      if (plaintext.length + tail.length !== bytes)
        fail("ciphertext_frame_invalid");
      return id;
    } catch {
      /* Try only the preserved dedicated and legacy keys, never a fallback key. */
    } finally {
      plaintext?.fill(0);
      tail?.fill(0);
    }
  }
  fail("ciphertext_key_integrity_failed");
}
async function readObject(root, storageKey) {
  privateDirectory(root);
  let current = root;
  for (const component of storageKey.split("/").slice(0, -1)) {
    current = path.join(current, component);
    privateDirectory(current);
  }
  const filename = trustedFile(
    path.join(root, storageKey),
    MAX_SINGLE_MEDIA_BYTES + FRAME_OVERHEAD,
  );
  const handle = await fsp.open(
    filename,
    fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
  );
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
async function listObjectKeys(root, prefix = "", budget = { entries: 0 }) {
  if (
    prefix &&
    !/^(?:social-encrypted|social-encrypted\/[1-9]\d*)$/.test(prefix)
  )
    fail("ciphertext_source_invalid");
  privateDirectory(root);
  const output = [];
  const directory = await fsp.opendir(root);
  for await (const item of directory) {
    if (++budget.entries > MAX_MAX_OBJECTS * 3 + 1)
      fail("snapshot_limit_exceeded");
    if (item.isSymbolicLink()) fail("ciphertext_source_invalid");
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory())
      output.push(
        ...(await listObjectKeys(path.join(root, item.name), relative, budget)),
      );
    else if (item.isFile() && KEY.test(relative)) output.push(relative);
    else fail("ciphertext_source_invalid");
    if (output.length > MAX_MAX_OBJECTS) fail("snapshot_limit_exceeded");
  }
  return output.sort();
}
const childEnvironment = () => ({
  PATH: "/usr/bin:/bin",
  HOME: os.tmpdir(),
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
});

async function ageTransform(args, input, outputHandle) {
  return new Promise((resolve, reject) => {
    const child = spawn("age", args, {
      env: childEnvironment(),
      shell: false,
      stdio: ["pipe", outputHandle ? outputHandle.fd : "pipe", "ignore"],
    });
    const chunks = [];
    let size = 0;
    let failed = false;
    const timer = setTimeout(() => {
      failed = true;
      child.kill("SIGKILL");
    }, 120000);
    child.stdout?.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_ARCHIVE_BYTES) {
        failed = true;
        child.kill("SIGKILL");
      } else chunks.push(chunk);
    });
    child.stdin.on("error", () => {
      failed = true;
    });
    child.once("error", () => {
      clearTimeout(timer);
      reject(new ContinuitySafetyError("age_operation_failed"));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (failed || code !== 0) {
        chunks.forEach((chunk) => chunk.fill(0));
        reject(new ContinuitySafetyError("age_operation_failed"));
      } else {
        const result = outputHandle ? null : Buffer.concat(chunks);
        chunks.forEach((chunk) => chunk.fill(0));
        resolve(result);
      }
    });
    child.stdin.end(input);
  });
}
function readRecipient(filename) {
  const value = fs.readFileSync(trustedFile(filename, 256), "utf8").trim();
  if (!/^age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/.test(value))
    fail("recipient_invalid");
  return value;
}

export async function exportCiphertextPackage({
  snapshot,
  sourceDirectory,
  keyMaterialFile,
  recipientFile,
  outputFile,
} = {}) {
  validateReferenceSnapshot(snapshot);
  privateDirectory(path.dirname(outputFile));
  if (!outputFile.endsWith(".age")) fail("ciphertext_output_invalid");
  const material = jsonFile(keyMaterialFile, 256 * 1024);
  const keys = deriveKeys(material);
  const recipient = readRecipient(recipientFile);
  let serialized;
  let output;
  let success = false;
  try {
    const localKeys = await listObjectKeys(sourceDirectory);
    if (
      JSON.stringify(localKeys) !==
      JSON.stringify(snapshot.uploads.map((u) => u.storage_key).sort())
    )
      fail("ciphertext_object_inventory_mismatch");
    const objects = [];
    for (const upload of snapshot.uploads) {
      const frame = await readObject(sourceDirectory, upload.storage_key);
      try {
        objects.push({
          storage_key: upload.storage_key,
          sha256: digest(frame),
          key_id: authenticateFrame(frame, upload.bytes, keys),
          ciphertext_b64: frame.toString("base64"),
        });
      } finally {
        frame.fill(0);
      }
    }
    serialized = Buffer.from(
      JSON.stringify({
        format: CIPHERTEXT_FORMAT,
        encoding: "CIRMED01-aes-256-gcm-original-ciphertext",
        snapshot,
        reference_sha256: referenceDigest(snapshot),
        database_contract_sha256:
          buildCurrentRecoveryManifest().contract_sha256,
        key_material: material,
        key_fingerprints: Object.fromEntries(
          keys.map((k) => [k.id, digest(k.key)]),
        ),
        objects,
      }),
    );
    if (serialized.length > MAX_ARCHIVE_BYTES) fail("snapshot_limit_exceeded");
    output = await fsp.open(outputFile, "wx", 0o600);
    await ageTransform(["-r", recipient], serialized, output);
    await output.sync();
    success = true;
    return {
      format: CIPHERTEXT_FORMAT,
      objects: objects.length,
      references: snapshot.references.length,
      ciphertext_only: true,
    };
  } catch (error) {
    if (error instanceof ContinuitySafetyError) throw error;
    fail("ciphertext_export_failed");
  } finally {
    serialized?.fill(0);
    keys.forEach((k) => k.key.fill(0));
    if (output) {
      await output.close();
      if (!success) await fsp.rm(outputFile, { force: true });
    }
  }
}

export function validateCiphertextArchive(archive) {
  if (
    !exact(archive, [
      "format",
      "encoding",
      "snapshot",
      "reference_sha256",
      "database_contract_sha256",
      "key_material",
      "key_fingerprints",
      "objects",
    ]) ||
    archive.format !== CIPHERTEXT_FORMAT ||
    archive.encoding !== "CIRMED01-aes-256-gcm-original-ciphertext" ||
    !Array.isArray(archive.objects)
  )
    fail("ciphertext_archive_invalid");
  if (
    archive.database_contract_sha256 !==
    buildCurrentRecoveryManifest().contract_sha256
  )
    fail("ciphertext_database_contract_mismatch");
  const snapshot = validateReferenceSnapshot(archive.snapshot);
  if (
    archive.reference_sha256 !== referenceDigest(snapshot) ||
    archive.objects.length !== snapshot.uploads.length
  )
    fail("ciphertext_reference_integrity_failed");
  const keys = deriveKeys(archive.key_material);
  try {
    if (
      JSON.stringify(archive.key_fingerprints) !==
      JSON.stringify(Object.fromEntries(keys.map((k) => [k.id, digest(k.key)])))
    )
      fail("ciphertext_key_integrity_failed");
    const records = new Map();
    for (const object of archive.objects) {
      if (
        !exact(object, ["storage_key", "sha256", "key_id", "ciphertext_b64"]) ||
        !KEY.test(object.storage_key) ||
        !SHA.test(object.sha256) ||
        typeof object.ciphertext_b64 !== "string" ||
        records.has(object.storage_key)
      )
        fail("ciphertext_archive_invalid");
      records.set(object.storage_key, object);
    }
    for (const upload of snapshot.uploads) {
      const object = records.get(upload.storage_key);
      if (
        !object ||
        object.ciphertext_b64.length >
          (MAX_SINGLE_MEDIA_BYTES + FRAME_OVERHEAD) * 1.5
      )
        fail("ciphertext_object_inventory_mismatch");
      const frame = Buffer.from(object.ciphertext_b64, "base64");
      try {
        if (
          frame.toString("base64") !== object.ciphertext_b64 ||
          digest(frame) !== object.sha256
        )
          fail("ciphertext_object_integrity_failed");
        if (authenticateFrame(frame, upload.bytes, keys) !== object.key_id)
          fail("ciphertext_key_integrity_failed");
      } finally {
        frame.fill(0);
      }
    }
    return archive;
  } finally {
    keys.forEach((k) => k.key.fill(0));
  }
}

/** Disposable local-only PG instance. No target/port/DSN override and no restore SQL input. */
export async function withIsolatedContinuityPostgres(pgMajor, operation) {
  if (![16, 17].includes(pgMajor)) fail("isolated_postgres_major_invalid");
  const bin = `/usr/lib/postgresql/${pgMajor}/bin`;
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "circles-ciphertext-pg-"),
  );
  const data = path.join(root, "data");
  // PG's socket pathname cap is 107 bytes, independent of the data/cache path.
  const socket = await fsp.mkdtemp("/tmp/circles-ciphertext-socket-");
  let started = false;
  let client;
  const run = (name, args) =>
    execFileSync(path.join(bin, name), args, {
      env: childEnvironment(),
      stdio: "ignore",
      timeout: 60000,
    });
  try {
    run("initdb", [
      "-D",
      data,
      "-A",
      "trust",
      "-U",
      "postgres",
      "--no-locale",
      "--encoding=UTF8",
    ]);
    // Unix socket in a unique 0700 directory; no TCP listener at all. Fixture port is socket-only.
    started = true;
    run("pg_ctl", [
      "-D",
      data,
      "-l",
      path.join(root, "postgres.log"),
      "-o",
      `-c listen_addresses='' -c unix_socket_directories='${socket}' -c statement_timeout=15000`,
      "-w",
      "start",
    ]);
    const require = createRequire(import.meta.url);
    const { Client } = require("pg");
    client = new Client({
      host: socket,
      port: 5432,
      user: "postgres",
      database: "postgres",
      connectionTimeoutMillis: 5000,
      query_timeout: 15000,
    });
    await client.connect();
    return await operation(client, root);
  } catch (error) {
    if (error instanceof ContinuitySafetyError) throw error;
    fail("isolated_postgres_failed");
  } finally {
    let cleanupFailed = false;
    try {
      await client?.end();
    } catch {
      cleanupFailed = true;
    }
    if (started && fs.existsSync(path.join(data, "postmaster.pid"))) {
      try {
        run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
      } catch {
        cleanupFailed = true;
      }
    }
    if (!cleanupFailed) {
      await fsp.rm(root, { recursive: true, force: true });
      await fsp.rm(socket, { recursive: true, force: true });
    }
    if (cleanupFailed) fail("isolated_postgres_cleanup_failed");
  }
}

/** Restore only allowlisted metadata/reference projections plus exact ciphertext into own fixture.
 * Application content/auth DB archives remain a separate recovery contract, never executable input.
 * The disposable target is always destroyed; no key file or plaintext media survives the drill.
 */
export async function importCiphertextPackage({
  archiveFile,
  identityFile,
  pgMajor = 17,
} = {}) {
  trustedFile(archiveFile, MAX_ARCHIVE_BYTES);
  trustedFile(identityFile, 256 * 1024);
  const serialized = await ageTransform(
    ["-d", "-i", identityFile, archiveFile],
    Buffer.alloc(0),
  );
  let archive;
  try {
    archive = validateCiphertextArchive(
      JSON.parse(serialized.toString("utf8")),
    );
  } catch (error) {
    if (error instanceof ContinuitySafetyError) throw error;
    fail("ciphertext_archive_invalid");
  } finally {
    serialized.fill(0);
  }
  return withIsolatedContinuityPostgres(pgMajor, async (client, root) => {
    const objectRoot = path.join(root, "objects");
    await fsp.mkdir(objectRoot, { mode: 0o700 });
    await client.query(
      "CREATE SCHEMA continuity; CREATE TABLE continuity.uploads (id integer PRIMARY KEY, user_id integer NOT NULL, storage_key text UNIQUE NOT NULL, url text NOT NULL, mime_type text NOT NULL, bytes integer NOT NULL); CREATE TABLE continuity.references (schema_name text NOT NULL, table_name text NOT NULL, column_name text NOT NULL, row_id integer NOT NULL, storage_key text NOT NULL REFERENCES continuity.uploads(storage_key), url text NOT NULL, PRIMARY KEY(schema_name,table_name,column_name,row_id))",
    );
    // Restore original schema/table/column names and immutable row identifiers in a minimal
    // projection. This is not a substitute for the separately encrypted full application DB.
    await client.query(
      'CREATE SCHEMA circles_app; CREATE SCHEMA circles_stories; CREATE TABLE circles_app."socialUploads" (id integer PRIMARY KEY, "userId" integer NOT NULL, "storageKey" text UNIQUE NOT NULL, url text NOT NULL, "mimeType" text NOT NULL, bytes integer NOT NULL)',
    );
    const projectionTables = new Map();
    for (const [schema, table, primary, column] of REFERENCE_SOURCES) {
      const identity = `${schema}.${table}`;
      const entry = projectionTables.get(identity) ?? {
        schema,
        table,
        primary,
        columns: [],
      };
      entry.columns.push(column);
      projectionTables.set(identity, entry);
    }
    for (const {
      schema,
      table,
      primary,
      columns,
    } of projectionTables.values()) {
      await client.query(
        `CREATE TABLE "${schema}"."${table}" ("${primary}" integer PRIMARY KEY, ${columns.map((column) => `"${column}" text`).join(",")})`,
      );
    }
    await client.query("BEGIN");
    for (const upload of archive.snapshot.uploads)
      await client.query({
        text: "INSERT INTO continuity.uploads(id,user_id,storage_key,url,mime_type,bytes) VALUES($1,$2,$3,$4,$5,$6)",
        values: [
          upload.id,
          upload.user_id,
          upload.storage_key,
          upload.url,
          upload.mime_type,
          upload.bytes,
        ],
      });
    for (const ref of archive.snapshot.references)
      await client.query({
        text: "INSERT INTO continuity.references(schema_name,table_name,column_name,row_id,storage_key,url) VALUES($1,$2,$3,$4,$5,$6)",
        values: [
          ref.schema,
          ref.table,
          ref.column,
          ref.row_id,
          ref.storage_key,
          ref.url,
        ],
      });
    for (const upload of archive.snapshot.uploads) {
      await client.query({
        text: 'INSERT INTO circles_app."socialUploads"(id,"userId","storageKey",url,"mimeType",bytes) VALUES($1,$2,$3,$4,$5,$6)',
        values: [
          upload.id,
          upload.user_id,
          upload.storage_key,
          upload.url,
          upload.mime_type,
          upload.bytes,
        ],
      });
    }
    for (const ref of archive.snapshot.references) {
      const source = REFERENCE_SOURCES.find(
        ([schema, table, , column]) =>
          schema === ref.schema && table === ref.table && column === ref.column,
      );
      if (!source) fail("snapshot_reference_invalid");
      const [schema, table, primary, column] = source;
      await client.query({
        text: `INSERT INTO "${schema}"."${table}"("${primary}","${column}") VALUES($1,$2) ON CONFLICT("${primary}") DO UPDATE SET "${column}"=EXCLUDED."${column}"`,
        values: [ref.row_id, ref.url],
      });
    }
    await client.query("COMMIT");
    for (const ref of archive.snapshot.references) {
      const [schema, table, primary, column] = REFERENCE_SOURCES.find(
        ([schema, table, , column]) =>
          schema === ref.schema && table === ref.table && column === ref.column,
      );
      const result = await client.query({
        text: `SELECT "${column}" AS url FROM "${schema}"."${table}" WHERE "${primary}"=$1 LIMIT 1`,
        values: [ref.row_id],
      });
      if (result.rows[0]?.url !== ref.url)
        fail("ciphertext_restored_reference_mismatch");
    }
    for (const object of archive.objects) {
      const filename = path.join(objectRoot, object.storage_key);
      await fsp.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
      await fsp.writeFile(
        filename,
        Buffer.from(object.ciphertext_b64, "base64"),
        { mode: 0o600, flag: "wx" },
      );
    }
    const uploads = (
      await client.query(
        "SELECT id,user_id,storage_key,url,mime_type,bytes FROM continuity.uploads ORDER BY id LIMIT 1001",
      )
    ).rows;
    const refs = (
      await client.query(
        'SELECT schema_name AS schema,table_name AS "table",column_name AS "column",row_id,storage_key,url FROM continuity.references ORDER BY schema_name,table_name,column_name,row_id LIMIT 100001',
      )
    ).rows;
    const sorted = (value) =>
      JSON.stringify(
        [...value].sort((a, b) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ),
      );
    if (
      sorted(uploads) !== sorted(archive.snapshot.uploads) ||
      sorted(refs) !== sorted(archive.snapshot.references)
    )
      fail("ciphertext_restored_reference_mismatch");
    for (const object of archive.objects)
      if (
        digest(await readObject(objectRoot, object.storage_key)) !==
        object.sha256
      )
        fail("ciphertext_restored_object_mismatch");
    return {
      format: CIPHERTEXT_FORMAT,
      isolated_pg_major: pgMajor,
      restored_objects: uploads.length,
      restored_references: refs.length,
      references_verified: true,
      keys_authenticated: true,
      target_destroyed_on_return: true,
      scope: "media-metadata-reference-projection-only",
    };
  });
}

export async function runCiphertextCli(argv = process.argv.slice(2)) {
  if (argv.length === 1 && argv[0] === "--help") {
    process.stdout.write(
      "All-account ciphertext continuity (local provider export only).\n--export-current-ciphertext --source-directory /private/objects --key-material-file /private/keys.json --recipient-file /private/recipient.txt --output-file /private/media.age (read-only current DB snapshot, trusted injected configuration only)\n--export-ciphertext --snapshot-file /private/snapshot.json --source-directory /private/objects --key-material-file /private/keys.json --recipient-file /private/recipient.txt --output-file /private/media.age\n--import-isolated --archive-file /private/media.age --identity-file /private/identity.agekey [--pg-major 16|17]\nImport has no target DSN and destroys its own reference-projection fixture. No plaintext media output.\n",
    );
    return 0;
  }
  const modes = [
    "--export-ciphertext",
    "--export-current-ciphertext",
    "--import-isolated",
  ];
  const mode = argv.shift();
  const options = {};
  const fields = {
    "--snapshot-file": "snapshotFile",
    "--source-directory": "sourceDirectory",
    "--key-material-file": "keyMaterialFile",
    "--recipient-file": "recipientFile",
    "--output-file": "outputFile",
    "--archive-file": "archiveFile",
    "--identity-file": "identityFile",
    "--pg-major": "pgMajor",
  };
  try {
    if (!modes.includes(mode) || argv.length % 2)
      fail("ciphertext_arguments_invalid");
    while (argv.length) {
      const flag = argv.shift();
      const field = fields[flag];
      const value = argv.shift();
      if (
        !field ||
        options[field] !== undefined ||
        !value ||
        value.startsWith("--")
      )
        fail("ciphertext_arguments_invalid");
      options[field] = value;
    }
    let result;
    if (mode === "--export-current-ciphertext") {
      if (
        Object.keys(options).sort().join("|") !==
        ["sourceDirectory", "keyMaterialFile", "recipientFile", "outputFile"]
          .sort()
          .join("|")
      )
        fail("ciphertext_arguments_invalid");
      const root = path.resolve(
        path.dirname(new URL(import.meta.url).pathname),
        "..",
      );
      const config = await import(
        pathToFileURL(path.join(root, "server/_core/postgres-config.mjs")).href
      );
      const require = createRequire(import.meta.url);
      const { Client } = require("pg");
      const client = new Client(
        config.getPostgresConnectionOptions(process.env, root),
      );
      const snapshot = await collectCiphertextSnapshot({
        client,
        origin: process.env.EXPO_PUBLIC_API_BASE_URL ?? null,
      });
      result = await exportCiphertextPackage({ ...options, snapshot });
    } else if (mode === "--export-ciphertext") {
      if (
        Object.keys(options).sort().join("|") !==
        [
          "snapshotFile",
          "sourceDirectory",
          "keyMaterialFile",
          "recipientFile",
          "outputFile",
        ]
          .sort()
          .join("|")
      )
        fail("ciphertext_arguments_invalid");
      result = await exportCiphertextPackage({
        ...options,
        snapshot: jsonFile(options.snapshotFile, 32 * 1024 * 1024),
      });
    } else {
      if (
        !options.archiveFile ||
        !options.identityFile ||
        Object.keys(options).some(
          (k) => !["archiveFile", "identityFile", "pgMajor"].includes(k),
        )
      )
        fail("ciphertext_arguments_invalid");
      result = await importCiphertextPackage({
        ...options,
        pgMajor: options.pgMajor === undefined ? 17 : Number(options.pgMajor),
      });
    }
    process.stdout.write(JSON.stringify(result) + "\n");
    return 0;
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        ok: false,
        error:
          error instanceof ContinuitySafetyError
            ? error.code
            : "ciphertext_operation_failed",
      }) + "\n",
    );
    return 1;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  process.exitCode = await runCiphertextCli();
