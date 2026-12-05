#!/usr/bin/env node
/** Synthetic source only. No DSN, SQL archive, provider configuration or target override. */
import fs from "node:fs";
import fsp from "node:fs/promises";
import { Buffer } from "node:buffer";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildCurrentRecoveryManifest } from "./check-current-recovery.mjs";
import { CURRENT_DAILY_HEALTH_PREDECESSOR_REPLAY } from "./build-current-daily-health.mjs";
import { assertReleaseFixtureEnvironment } from "./lib/release-isolation.mjs";
import {
  collectCiphertextSnapshot,
  exportCiphertextPackage,
  validateCiphertextArchive,
} from "./recovery-ciphertext.mjs";
import {
  readContentCatalog,
  readRelationRows,
  assertForeignKeys,
  sha256,
  quoted,
  relationSql,
} from "./lib/application-content-catalog.mjs";

export const APPLICATION_ARCHIVE_FORMAT =
  "circles-synthetic-application-content-v1";
export const SELECTED_LINEAGE = "selected-current-feature-source-v1";
const HEALTH_REPLAY = Object.freeze([
  ...CURRENT_DAILY_HEALTH_PREDECESSOR_REPLAY,
  "operations/migrations/0067_circles_ops_current_health.sql",
]);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024;
const owned = new WeakSet();
const originalCatalogs = new WeakMap();
/** Sessions must not revive merely because application content was restored. Durable security
 * clocks, mappings, erasure work and receipts ARE retained; pending bearer capabilities are not.
 */
export const RECREATE_EMPTY_AUTH = Object.freeze([
  "circles_app.applicationSessions",
  "circles_auth.oauth_pending_states",
  "circles_auth.google_flows",
  "circles_auth.google_handoffs",
  "circles_auth.google_deletion_proofs",
  "circles_admin.sessions",
  "circles_admin.supabase_sessions",
]);
export const SUPPLEMENTAL_DURABLE = Object.freeze(["circles_retention.holds"]);
export const FULL_LINEAGE_PREREQUISITES = Object.freeze([
  "trusted original circles_admin installation SQL/catalog and executable trigger/native/admin helpers: audit, auth_subjects, entity_state, operators, report_reviews, sessions, settings, supabase_sessions; the reachable provider-baseline test fixture is not original installer material",
  "complete admitted original public/provider/cron catalog and installation; genuine public setup SQL exists in Git, but provider-owned auth prerequisites, original jobs 1-7 and pg_cron extension material are not reproduced by this tool; reduced tests/fixtures/retention-0031-prerequisites.sql is not original 0030 replay",
  "full original installation must agree with the admitted DB-14 receipt/health companion lineage and exact 0067 successor already replayed by this selected profile; original 0015 business UNIQUE and 0018 bigint identity primary key are preserved, and incompatible 0022 remains refused rather than forced through",
]);
function fail(code) {
  throw new Error(code);
}
function exactKeys(value, fields) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join("|") === [...fields].sort().join("|")
  );
}
function privateFile(filename, limit) {
  if (typeof filename !== "string" || !path.isAbsolute(filename))
    fail("content_private_file_invalid");
  const stat = fs.lstatSync(filename);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid() ||
    stat.mode & 0o077 ||
    stat.size < 1 ||
    stat.size > limit
  )
    fail("content_private_file_invalid");
  return filename;
}
function privateDirectory(directory) {
  if (typeof directory !== "string" || !path.isAbsolute(directory))
    fail("content_private_directory_invalid");
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid() ||
    stat.mode & 0o077
  )
    fail("content_private_directory_invalid");
  return directory;
}
const tool = (filename, args, input) => {
  try {
    return execFileSync(filename, args, {
      env: {
        PATH: "/usr/bin:/bin",
        HOME: os.tmpdir(),
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
      },
      input,
      timeout: 120000,
      maxBuffer: MAX_ARCHIVE_BYTES,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    fail("content_encryption_tool_failed");
  }
};
async function lineage() {
  const { CURRENT_FEATURE_MIGRATIONS } =
    await import("../tests/helpers/release-current-pg-fixture.ts");
  const extra = [
    "tests/helpers/release-current-pg-fixture.ts",
    "tests/helpers/safety-pg-fixture.ts",
    "tests/helpers/migration-chain.ts",
    "tests/fixtures/retention-0031-prerequisites.sql",
    "scripts/application-content-recovery.mjs",
    "scripts/lib/application-content-catalog.mjs",
    "scripts/build-current-daily-health.mjs",
    "tests/fixtures/daily-health-2026-12-03.sql",
  ];
  return {
    profile: SELECTED_LINEAGE,
    full_operational_lineage: false,
    contract_sha256: buildCurrentRecoveryManifest(ROOT).contract_sha256,
    replay: [
      ...CURRENT_FEATURE_MIGRATIONS,
      "operations/migrations/0025_circles_media_upload_budget.sql",
      "operations/remediation/media_objects_key_regex_compat.sql",
      ...HEALTH_REPLAY,
    ].map((p) => ({
      path: p,
      sha256: sha256(fs.readFileSync(path.join(ROOT, p))),
    })),
    adapter: extra.map((p) => ({
      path: p,
      sha256: sha256(fs.readFileSync(path.join(ROOT, p))),
    })),
    prerequisites: [...FULL_LINEAGE_PREREQUISITES],
  };
}
export async function withApplicationRecoverySource(options, operation) {
  assertReleaseFixtureEnvironment();
  if (
    !exactKeys(options, ["pgMajor", "profile"]) ||
    ![16, 17].includes(options.pgMajor)
  )
    fail("content_source_arguments_invalid");
  if (options.profile === "full")
    fail("content_full_original_lineage_unavailable");
  if (
    options.profile !== SELECTED_LINEAGE ||
    typeof operation !== "function" ||
    process.cwd() !== ROOT
  )
    fail("content_source_profile_invalid");
  const { withCurrentFeaturePostgres } =
    await import("../tests/helpers/release-current-pg-fixture.ts");
  return withCurrentFeaturePostgres(options.pgMajor, async (fixture) => {
    const { replayLocalFixtureMigration } =
      await import("../tests/helpers/migration-chain.ts");
    await replayLocalFixtureMigration(
      fixture.owner,
      "operations/migrations/0025_circles_media_upload_budget.sql",
    );
    await fixture.owner.query("BEGIN");
    try {
      await fixture.owner.query(
        fs.readFileSync(
          path.join(
            ROOT,
            "operations/remediation/media_objects_key_regex_compat.sql",
          ),
          "utf8",
        ),
      );
      await fixture.owner.query("COMMIT");
    } catch (error) {
      await fixture.owner.query("ROLLBACK");
      throw error;
    }
    for (const source of HEALTH_REPLAY)
      await fixture.owner.query(
        fs.readFileSync(path.join(ROOT, source), "utf8"),
      );
    await fixture.owner.query("SET TIME ZONE 'UTC'; SET DateStyle='ISO, YMD'");
    const capability = Object.freeze({
      fixture: Object.freeze({ ...fixture }),
      binding: await lineage(),
    });
    originalCatalogs.set(
      capability,
      JSON.stringify(await readContentCatalog(fixture.owner)),
    );
    owned.add(capability);
    try {
      return await operation(capability);
    } finally {
      owned.delete(capability);
      originalCatalogs.delete(capability);
    }
  });
}
function declaredCoverage(catalog) {
  const manifest = buildCurrentRecoveryManifest(ROOT);
  const declared = [
    ...new Set([
      ...manifest.private_relations.map((r) => r.relation),
      ...manifest.additional_durable_relations,
      ...manifest.recreate_empty,
      ...RECREATE_EMPTY_AUTH,
      ...SUPPLEMENTAL_DURABLE,
    ]),
  ].sort();
  const actual = catalog.relations
    .filter((r) => r.kind === "r")
    .map((r) => `${r.schema}.${r.name}`)
    .sort();
  const unknown = actual.filter((r) => !declared.includes(r));
  if (unknown.length) fail("content_undeclared_durable_relation");
  const missing = declared.filter((r) => !actual.includes(r));
  const recreated = actual.filter((r) => RECREATE_EMPTY_AUTH.includes(r));
  return {
    present: actual,
    retained: actual.filter((r) => !recreated.includes(r)),
    recreate_empty: recreated,
    missing_declared: missing,
    provider_owned_exclusions: manifest.provider_owned_exclusions,
  };
}
async function sequenceState(client, catalog) {
  const output = [];
  for (const sequence of catalog.sequences) {
    const relation = `${sequence.schema}.${sequence.name}`;
    const row = (
      await client.query(
        `SELECT last_value::text AS last_value,is_called FROM ${relationSql(relation)} LIMIT 1`,
      )
    ).rows[0];
    output.push({ relation, ...row });
  }
  return output;
}
async function capture(capability) {
  if (!owned.has(capability)) fail("content_owned_source_required");
  if (JSON.stringify(capability.binding) !== JSON.stringify(await lineage()))
    fail("content_source_lineage_drift");
  const { owner } = capability.fixture;
  await owner.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const catalog = await readContentCatalog(owner);
    const coverage = declaredCoverage(catalog);
    if (JSON.stringify(catalog) !== originalCatalogs.get(capability))
      fail("content_source_catalog_drift");
    await assertForeignKeys(owner, catalog);
    const relations = [];
    const budget = { rows: 0, bytes: 0 };
    for (const relation of coverage.retained)
      relations.push(await readRelationRows(owner, catalog, relation, budget));
    const sequences = await sequenceState(owner, catalog);
    await owner.query("COMMIT");
    return {
      catalog,
      catalog_sha256: sha256(JSON.stringify(catalog)),
      coverage,
      relations,
      sequences,
    };
  } catch (error) {
    await owner.query("ROLLBACK");
    throw error;
  }
}
export async function exportApplicationContentArchive(options) {
  assertReleaseFixtureEnvironment();
  if (
    !exactKeys(options, [
      "source",
      "sourceDirectory",
      "keyMaterialFile",
      "recipientFile",
      "outputFile",
    ]) ||
    !owned.has(options.source)
  )
    fail("content_export_arguments_invalid");
  privateDirectory(path.dirname(options.outputFile));
  if (!options.outputFile.endsWith(".age"))
    fail("content_archive_extension_invalid");
  privateFile(options.recipientFile, 256);
  privateFile(options.keyMaterialFile, 256 * 1024);
  const recipient = fs.readFileSync(options.recipientFile, "utf8").trim();
  if (!/^age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/.test(recipient))
    fail("content_recipient_invalid");
  const temp = await fsp.mkdtemp(
    path.join(os.tmpdir(), "circles-application-package-"),
  );
  let serialized;
  let encrypted;
  try {
    // Source is a tool-created quiescent synthetic fixture. No app/server is running against it.
    // A second capture after media collection must match byte-for-byte, including sequences.
    const data = await capture(options.source);
    const snapshot = await collectCiphertextSnapshot({
      client: {
        connect: async () => undefined,
        end: async () => undefined,
        query: (q) => options.source.fixture.owner.query(q),
      },
    });
    const mediaFile = path.join(temp, "media.age");
    await exportCiphertextPackage({
      snapshot,
      sourceDirectory: options.sourceDirectory,
      keyMaterialFile: options.keyMaterialFile,
      recipientFile: options.recipientFile,
      outputFile: mediaFile,
    });
    const hashes = new Map();
    for (const upload of snapshot.uploads) {
      const frame = await fsp.readFile(
        path.join(options.sourceDirectory, upload.storage_key),
      );
      try {
        hashes.set(upload.storage_key, sha256(frame));
      } finally {
        frame.fill(0);
      }
    }
    assertDatabaseMediaRows(data, snapshot, hashes);
    if (JSON.stringify(data) !== JSON.stringify(await capture(options.source)))
      fail("content_source_changed_during_archive");
    const media = fs.readFileSync(mediaFile);
    serialized = Buffer.from(
      JSON.stringify({
        format: APPLICATION_ARCHIVE_FORMAT,
        lineage: options.source.binding,
        data,
        media: {
          encoding: "age-original-ciphertext-package",
          sha256: sha256(media),
          base64: media.toString("base64"),
        },
      }),
    );
    if (serialized.length > MAX_ARCHIVE_BYTES) fail("content_archive_limit");
    encrypted = tool("/usr/bin/age", ["-r", recipient], serialized);
    await fsp.writeFile(options.outputFile, encrypted, {
      mode: 0o600,
      flag: "wx",
    });
    return {
      format: APPLICATION_ARCHIVE_FORMAT,
      encrypted_archive_sha256: sha256(encrypted),
      scope: SELECTED_LINEAGE,
      full_r5_complete: false,
      relations: data.relations.map((r) => ({
        relation: r.relation,
        rows: r.rows.length,
        sha256: r.sha256,
      })),
      sequences: data.sequences.length,
      coverage: data.coverage,
      objects: snapshot.uploads.length,
      references: snapshot.references.length,
    };
  } finally {
    serialized?.fill(0);
    encrypted?.fill(0);
    await fsp.rm(temp, { recursive: true, force: true });
  }
}
function validateData(data, expectedCatalog) {
  if (
    !exactKeys(data, [
      "catalog",
      "catalog_sha256",
      "coverage",
      "relations",
      "sequences",
    ]) ||
    data.catalog_sha256 !== sha256(JSON.stringify(data.catalog)) ||
    JSON.stringify(data.catalog) !== JSON.stringify(expectedCatalog)
  )
    fail("content_exact_catalog_drift");
  const coverage = declaredCoverage(expectedCatalog);
  if (JSON.stringify(data.coverage) !== JSON.stringify(coverage))
    fail("content_coverage_drift");
  if (
    !Array.isArray(data.relations) ||
    JSON.stringify(data.relations.map((r) => r.relation)) !==
      JSON.stringify(coverage.retained)
  )
    fail("content_relation_inventory_drift");
  const budget = { rows: 0, bytes: 0 };
  for (const table of data.relations) {
    if (
      !exactKeys(table, ["relation", "columns", "rows", "sha256"]) ||
      !Array.isArray(table.rows) ||
      table.sha256 !== sha256(JSON.stringify(table.rows))
    )
      fail("content_row_integrity_failed");
    const [schema, relation] = table.relation.split(".");
    const columns = expectedCatalog.columns
      .filter((c) => c.schema === schema && c.relation === relation)
      .map((c) => c.name);
    if (JSON.stringify(columns) !== JSON.stringify(table.columns))
      fail("content_column_inventory_drift");
    for (const row of table.rows) {
      if (typeof row !== "string" || !exactKeys(JSON.parse(row), columns))
        fail("content_row_shape_invalid");
      budget.rows++;
      budget.bytes += Buffer.byteLength(row);
      if (budget.rows > 100000 || budget.bytes > 48 * 1024 * 1024)
        fail("content_snapshot_limit");
    }
  }
  if (
    !Array.isArray(data.sequences) ||
    data.sequences.length !== expectedCatalog.sequences.length
  )
    fail("content_sequence_inventory_drift");
  for (const [index, state] of data.sequences.entries()) {
    const s = expectedCatalog.sequences[index];
    if (
      !exactKeys(state, ["relation", "last_value", "is_called"]) ||
      state.relation !== `${s.schema}.${s.name}` ||
      typeof state.last_value !== "string" ||
      !/^-?\d{1,20}$/.test(state.last_value) ||
      typeof state.is_called !== "boolean" ||
      BigInt(state.last_value) < BigInt(s.min) ||
      BigInt(state.last_value) > BigInt(s.max)
    )
      fail("content_sequence_state_invalid");
  }
}
async function readArchive(archiveFile, identityFile) {
  privateFile(archiveFile, MAX_ARCHIVE_BYTES);
  privateFile(identityFile, 256 * 1024);
  const bytes = tool("/usr/bin/age", ["-d", "-i", identityFile, archiveFile]);
  try {
    const archive = JSON.parse(bytes.toString("utf8"));
    if (
      !exactKeys(archive, ["format", "lineage", "data", "media"]) ||
      archive.format !== APPLICATION_ARCHIVE_FORMAT ||
      JSON.stringify(archive.lineage) !== JSON.stringify(await lineage())
    )
      fail("content_archive_lineage_drift");
    if (
      !exactKeys(archive.media, ["encoding", "sha256", "base64"]) ||
      archive.media.encoding !== "age-original-ciphertext-package" ||
      typeof archive.media.base64 !== "string"
    )
      fail("content_media_invalid");
    const media = Buffer.from(archive.media.base64, "base64");
    try {
      if (
        media.toString("base64") !== archive.media.base64 ||
        sha256(media) !== archive.media.sha256
      )
        fail("content_media_integrity_failed");
    } finally {
      media.fill(0);
    }
    return archive;
  } finally {
    bytes.fill(0);
  }
}
async function restoreRows(fixture, data) {
  const { owner } = fixture;
  await owner.query("BEGIN");
  try {
    // This target is unexposed and disposable; suppress only row-trigger side effects during
    // historical import, NOT catalog guards, CHECK/NOT NULL/UNIQUE or post-import FK checks.
    await owner.query("SET LOCAL session_replication_role='replica'");
    for (const table of data.relations) {
      if (
        Number(
          (
            await owner.query(
              `SELECT count(*) AS count FROM ${relationSql(table.relation)} LIMIT 1`,
            )
          ).rows[0].count,
        ) !== 0
      )
        fail("content_target_not_empty");
      for (let offset = 0; offset < table.rows.length; offset += 250) {
        const batch = `[${table.rows.slice(offset, offset + 250).join(",")}]`;
        await owner.query({
          text: `INSERT INTO ${relationSql(table.relation)} (${table.columns.map(quoted).join(",")}) OVERRIDING SYSTEM VALUE SELECT ${table.columns.map(quoted).join(",")} FROM json_populate_recordset(NULL::${relationSql(table.relation)},$1::json)`,
          values: [batch],
        });
      }
    }
    for (const sequence of data.sequences)
      await owner.query({
        text: "SELECT pg_catalog.setval($1::regclass,$2::bigint,$3::boolean) LIMIT 1",
        values: [
          relationSql(sequence.relation),
          sequence.last_value,
          sequence.is_called,
        ],
      });
    await owner.query("SET LOCAL session_replication_role='origin'");
    await assertForeignKeys(owner, data.catalog);
    for (const relation of data.coverage.recreate_empty)
      if (
        Number(
          (
            await owner.query(
              `SELECT count(*) AS count FROM ${relationSql(relation)} LIMIT 1`,
            )
          ).rows[0].count,
        )
      )
        fail("content_auth_not_empty");
    const budget = { rows: 0, bytes: 0 };
    for (const table of data.relations)
      if (
        JSON.stringify(
          await readRelationRows(owner, data.catalog, table.relation, budget),
        ) !== JSON.stringify(table)
      )
        fail("content_restored_rows_mismatch");
    if (
      JSON.stringify(await sequenceState(owner, data.catalog)) !==
      JSON.stringify(data.sequences)
    )
      fail("content_restored_sequences_mismatch");
    if (
      JSON.stringify(await readContentCatalog(owner)) !==
      JSON.stringify(data.catalog)
    )
      fail("content_restored_catalog_drift");
    await owner.query("COMMIT");
  } catch (error) {
    await owner.query("ROLLBACK");
    throw error;
  }
}
async function restoreMedia(fixture, archive, identityFile) {
  const temp = await fsp.mkdtemp(
    path.join(os.tmpdir(), "circles-application-media-"),
  );
  let serialized;
  try {
    const mediaFile = path.join(temp, "media.age");
    await fsp.writeFile(
      mediaFile,
      Buffer.from(archive.media.base64, "base64"),
      { mode: 0o600, flag: "wx" },
    );
    serialized = tool("/usr/bin/age", ["-d", "-i", identityFile, mediaFile]);
    const media = validateCiphertextArchive(
      JSON.parse(serialized.toString("utf8")),
    );
    const snapshot = await collectCiphertextSnapshot({
      client: {
        connect: async () => undefined,
        end: async () => undefined,
        query: (q) => fixture.owner.query(q),
      },
    });
    if (JSON.stringify(snapshot) !== JSON.stringify(media.snapshot))
      fail("content_restored_media_reference_drift");
    assertDatabaseMediaRows(
      archive.data,
      snapshot,
      new Map(media.objects.map((o) => [o.storage_key, o.sha256])),
    );
    const objectRoot = path.join(temp, "objects");
    await fsp.mkdir(objectRoot, { mode: 0o700 });
    for (const object of media.objects) {
      const file = path.join(objectRoot, object.storage_key);
      await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fsp.writeFile(file, Buffer.from(object.ciphertext_b64, "base64"), {
        mode: 0o600,
        flag: "wx",
      });
      if (sha256(await fsp.readFile(file)) !== object.sha256)
        fail("content_restored_ciphertext_mismatch");
    }
    return {
      objects: media.objects.length,
      references: snapshot.references.length,
      original_keys_verified: true,
      key_material_authenticated: true,
      plaintext_media_written: false,
    };
  } finally {
    serialized?.fill(0);
    await fsp.rm(temp, { recursive: true, force: true });
  }
}
export async function importApplicationContentArchive(
  options,
  verifyApplication,
) {
  assertReleaseFixtureEnvironment();
  if (
    !exactKeys(options, ["archiveFile", "identityFile", "pgMajor"]) ||
    ![16, 17].includes(options.pgMajor) ||
    (verifyApplication !== undefined && typeof verifyApplication !== "function")
  )
    fail("content_import_arguments_invalid");
  const archive = await readArchive(options.archiveFile, options.identityFile);
  return withApplicationRecoverySource(
    { pgMajor: options.pgMajor, profile: SELECTED_LINEAGE },
    async (target) => {
      const catalog = await readContentCatalog(target.fixture.owner);
      validateData(archive.data, catalog);
      await restoreRows(target.fixture, archive.data);
      const media = await restoreMedia(
        target.fixture,
        archive,
        options.identityFile,
      );
      // Callback is only fixture connection plumbing. It cannot select or retain an external target.
      const application = verifyApplication
        ? await verifyApplication(target.fixture)
        : { observed: false };
      return {
        format: APPLICATION_ARCHIVE_FORMAT,
        scope: SELECTED_LINEAGE,
        full_r5_complete: false,
        full_operational_lineage: false,
        exact_catalog_verified: true,
        all_retained_rows_verified: true,
        sequences_verified: archive.data.sequences.length,
        coverage: archive.data.coverage,
        relation_counts: archive.data.relations.map((r) => ({
          relation: r.relation,
          rows: r.rows.length,
        })),
        media,
        application,
        prerequisites: FULL_LINEAGE_PREREQUISITES,
        target_destroyed_on_return: true,
      };
    },
  );
}
export async function runApplicationRecoveryCli(argv = process.argv.slice(2)) {
  try {
    if (argv.length === 1 && argv[0] === "--help") {
      process.stdout.write(
        "Synthetic source-bound application DB+media recovery. Run with node --import tsx.\n--import-isolated --archive-file /private/content.age --identity-file /private/identity.agekey --pg-major 16|17\n--check-full-prerequisites (fails closed; prints precise source prerequisites)\nExport API accepts only a live tool-owned synthetic source capability, never a DSN. Import always creates and destroys its target. No schema SQL or plaintext media in archives. Auth sessions/pending flows are recreated empty; durable authority, identity mappings and histories are retained.\n",
      );
      return 0;
    }
    if (argv.length === 1 && argv[0] === "--check-full-prerequisites") {
      process.stdout.write(
        JSON.stringify({
          full_r5_complete: false,
          prerequisites: FULL_LINEAGE_PREREQUISITES,
        }) + "\n",
      );
      return 1;
    }
    if (
      argv.length !== 7 ||
      argv[0] !== "--import-isolated" ||
      argv[1] !== "--archive-file" ||
      argv[3] !== "--identity-file" ||
      argv[5] !== "--pg-major" ||
      !["16", "17"].includes(argv[6])
    )
      fail("content_cli_arguments_invalid");
    const result = await importApplicationContentArchive({
      archiveFile: argv[2],
      identityFile: argv[4],
      pgMajor: Number(argv[6]),
    });
    process.stdout.write(JSON.stringify(result) + "\n");
    return 0;
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        ok: false,
        category: /^content_[a-z_]+$/.test(error?.message ?? "")
          ? error.message
          : "content_operation_failed",
        production_access: false,
      }) + "\n",
    );
    return 1;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  process.exitCode = await runApplicationRecoveryCli();

/** Database-resident media is durable content too, not an unchecked plaintext bytea export.
 * Current supported profile admits only original-key CIRMED01 ciphertext also represented by
 * the authenticated media inventory. Unclaimed/foreign/plaintext blobs fail closed.
 */
function assertDatabaseMediaRows(data, snapshot, hashes) {
  const table = data.relations.find(
    (r) => r.relation === "circles_publish.mediaObjects",
  );
  if (!table) fail("content_database_media_inventory_missing");
  for (const serialized of table.rows) {
    const row = JSON.parse(serialized);
    if (
      !snapshot.uploads.some((u) => u.storage_key === row.key) ||
      typeof row.bytes !== "string" ||
      !/^\\x[0-9a-f]+$/.test(row.bytes)
    )
      fail("content_database_media_key_unsupported");
    const bytes = Buffer.from(row.bytes.slice(2), "hex");
    try {
      if (
        bytes.subarray(0, 8).toString("ascii") !== "CIRMED01" ||
        sha256(bytes) !== hashes.get(row.key)
      )
        fail("content_database_media_ciphertext_drift");
    } finally {
      bytes.fill(0);
    }
  }
}
