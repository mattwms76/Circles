#!/usr/bin/env node
/** SYNTHETIC ONLY. Creates source and restore clusters; accepts no DB/provider/key inputs. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { Buffer } from "node:buffer";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  withCurrentFeaturePostgres,
  CURRENT_FEATURE_FIXTURE_LIMITS,
} from "../tests/helpers/release-current-pg-fixture.ts";
import {
  collectCiphertextSnapshot,
  exportCiphertextPackage,
  importCiphertextPackage,
  REFERENCE_SOURCES,
} from "./recovery-ciphertext.mjs";
import { buildCurrentRecoveryManifest } from "./check-current-recovery.mjs";
import {
  FOUNDATION_READINESS_SQL,
  FOUNDATION_CATALOG_SQL,
} from "../shared/database-foundation-contract.mjs";
import { MANDATORY_COLUMNS_READINESS_SQL } from "../shared/database-mandatory-contract.mjs";
import { assertReleaseFixtureEnvironment } from "./lib/release-isolation.mjs";
import { relationSql } from "./lib/application-content-catalog.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const environment = (home) => ({
  PATH: "/usr/bin:/bin",
  HOME: home,
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
});
function tool(name, args, home, input) {
  try {
    return execFileSync(name, args, {
      env: environment(home),
      input,
      timeout: 120000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (cause) {
    const error = new Error(
      `synthetic_tool_${path.basename(name).replaceAll("-", "_")}_failed`,
    );
    error.constraint = String(cause.stderr ?? "").match(
      /(?:violates[^\n]*constraint|violates foreign key constraint) "([A-Za-z0-9_]+)"/,
    )?.[1];
    throw error;
  }
}
function seal(key, plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([
    Buffer.from("CIRMED01"),
    iv,
    cipher.getAuthTag(),
    body,
  ]);
}
async function run(major) {
  assertReleaseFixtureEnvironment();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "circles-current-recovery-"),
  );
  const report = {
    format: "circles-synthetic-current-recovery-v1",
    status: "running",
    pg_major: major,
    provider_boundary: "none",
    scope: "synthetic-current-feature-database-plus-all-account-media",
    production_access: false,
    limits: CURRENT_FEATURE_FIXTURE_LIMITS,
  };
  try {
    const identity = path.join(root, "identity.agekey");
    tool("/usr/bin/age-keygen", ["-o", identity], root);
    await fs.chmod(identity, 0o600);
    const recipient = tool("/usr/bin/age-keygen", ["-y", identity], root)
      .toString()
      .trim();
    const recipientFile = path.join(root, "recipient");
    await fs.writeFile(recipientFile, recipient, { mode: 0o600 });
    const dedicated = randomBytes(32);
    const legacySession = randomBytes(48).toString("base64url");
    const legacy = createHash("sha256")
      .update(legacySession)
      .update("circles-media-v1")
      .digest();
    const keyMaterialFile = path.join(root, "keys.json");
    await fs.writeFile(
      keyMaterialFile,
      JSON.stringify({
        format: "circles-media-key-material-v1",
        dedicated: dedicated.toString("base64"),
        legacy_session: legacySession,
      }),
      { mode: 0o600 },
    );
    const sourceDirectory = path.join(root, "objects");
    await fs.mkdir(sourceDirectory, { mode: 0o700 });
    const objects = [];
    for (const actor of [1, 2]) {
      const key = `social-encrypted/${actor}/${randomUUID()}.jpg.enc`;
      const bytes = Buffer.from(`synthetic-ciphertext-actor-${actor}`);
      const frame = seal(actor === 1 ? dedicated : legacy, bytes);
      const file = path.join(sourceDirectory, key);
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fs.writeFile(file, frame, { mode: 0o600 });
      objects.push({ key, url: `/media/${key}`, bytes: bytes.length });
      bytes.fill(0);
      frame.fill(0);
    }
    dedicated.fill(0);
    legacy.fill(0);
    const archiveFile = path.join(root, "media.age");
    let snapshot;
    let dump;
    let sourceCatalog;
    const presentEmptyAuth = [];
    const missingOriginalAdminAuth = [];
    await withCurrentFeaturePostgres(
      major,
      async ({ owner, runtime, migrations }) => {
        await owner.query(
          `INSERT INTO circles_app.users(id,"openId",email) VALUES (1,'synthetic-recovery-one','one@example.invalid'),(2,'synthetic-recovery-two','two@example.invalid')`,
        );
        for (const [index, object] of objects.entries()) {
          const id = index + 1;
          await owner.query({
            text: 'INSERT INTO circles_app."socialUploads"(id,"userId","storageKey",url,"mimeType",bytes) VALUES ($1,$1,$2,$3,\'image/jpeg\',$4)',
            values: [id, object.key, object.url, object.bytes],
          });
          await owner.query({
            text: "INSERT INTO circles_app.profiles(id,\"userId\",name,handle,bio,avatar,cover) VALUES ($1,$1,'Synthetic',$2,'',$3,$3)",
            values: [id, `synthetic${id}`, object.url],
          });
          await owner.query({
            text: "INSERT INTO circles_app.circles(id,\"ownerId\",name,description,category,image) VALUES ($1,$1,'Synthetic','','Art',$2)",
            values: [id, object.url],
          });
          await owner.query({
            text: "INSERT INTO circles_app.posts(id,\"authorId\",\"circleId\",text,media,\"mediaType\",space) VALUES ($1,$1,$1,'Synthetic',$2,'photo','adult')",
            values: [id, object.url],
          });
          await owner.query({
            text: 'INSERT INTO circles_app."postVideoPosters"("postId",poster) VALUES ($1,$2)',
            values: [id, object.url],
          });
          await owner.query({
            text: "INSERT INTO circles_app.conversations(id,kind,\"directKey\") VALUES ($1,'direct',$2);",
            values: [id, `synthetic-recovery-${id}`],
          });
          await owner.query({
            text: 'INSERT INTO circles_app."conversationParticipants"("conversationId","userId") VALUES ($1,1),($1,2)',
            values: [id],
          });
          await owner.query({
            text: 'INSERT INTO circles_app.messages(id,"conversationId","authorId",text,media) VALUES ($1,$1,$1,\'Synthetic\',$2)',
            values: [id, object.url],
          });
          await owner.query({
            text: "INSERT INTO circles_app.streams(id,\"hostId\",title,thumbnail,status,\"endedAt\") VALUES ($1,$1,'Synthetic',$2,'ended',clock_timestamp())",
            values: [id, object.url],
          });
          await owner.query({
            text: 'INSERT INTO circles_app."liveChat"(id,"streamId","userId","userName",avatar,text) VALUES ($1,$1,$1,\'Synthetic\',$2,\'Synthetic\')',
            values: [id, object.url],
          });
          await owner.query({
            text: 'INSERT INTO circles_stories.stories(id,"authorId","operationId","payloadHash",text,media,"mediaType",space,"deletedAt") OVERRIDING SYSTEM VALUE VALUES ($1,$1,$2,$3,\'Synthetic held Story\',$4,\'photo\',\'adult\',clock_timestamp())',
            values: [id, randomUUID(), "a".repeat(64), object.url],
          });
          await owner.query({
            text: 'INSERT INTO circles_app."contentTakedowns"("targetType","targetId",reason) VALUES (\'story\',$1,\'Synthetic active retention hold\')',
            values: [id],
          });
        }
        const adapter = {
          connect: async () => undefined,
          end: async () => undefined,
          query: (query) => runtime.query(query),
        };
        snapshot = await collectCiphertextSnapshot({ client: adapter });
        assert.equal(snapshot.uploads.length, 2);
        assert.equal(snapshot.references.length, REFERENCE_SOURCES.length * 2);
        await exportCiphertextPackage({
          snapshot,
          sourceDirectory,
          keyMaterialFile,
          recipientFile,
          outputFile: archiveFile,
        });
        report.migrations = migrations;
        sourceCatalog = (await owner.query(FOUNDATION_CATALOG_SQL)).rows[0]
          .catalog;
        const config = owner.connectionParameters;
        const args = [
          "-h",
          config.host,
          "-p",
          String(config.port),
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-Fc",
          "--no-owner",
        ];
        for (const transient of buildCurrentRecoveryManifest().recreate_empty) {
          const existing = (
            await owner.query(
              "SELECT pg_catalog.to_regclass($1)::text AS relation LIMIT 1",
              [relationSql(transient)],
            )
          ).rows[0].relation;
          if (!existing) {
            if (
              ![
                "circles_admin.sessions",
                "circles_admin.supabase_sessions",
              ].includes(transient)
            )
              throw Object.assign(new Error("Required auth relation missing"), {
                code: "synthetic_required_auth_relation_missing",
              });
            missingOriginalAdminAuth.push(transient);
            continue;
          }
          presentEmptyAuth.push(transient);
          args.push(`--exclude-table-data=${relationSql(transient)}`);
        }
        dump = tool(`/usr/lib/postgresql/${major}/bin/pg_dump`, args, root);
      },
    );
    for (const pgMajor of [16, 17]) {
      const media = await importCiphertextPackage({
        archiveFile,
        identityFile: identity,
        pgMajor,
      });
      assert.equal(media.restored_objects, 2);
      assert.equal(media.restored_references, REFERENCE_SOURCES.length * 2);
    }
    const staging = path.join(root, "staging");
    await fs.mkdir(staging, { mode: 0o700 });
    await fs.writeFile(path.join(staging, "database.dump"), dump, {
      mode: 0o600,
    });
    const dumpSha = sha(dump);
    dump.fill(0);
    await fs.copyFile(archiveFile, path.join(staging, "media.age"));
    await fs.writeFile(
      path.join(staging, "contract.json"),
      JSON.stringify(buildCurrentRecoveryManifest()),
      { mode: 0o600 },
    );
    const tar = tool(
      "/usr/bin/tar",
      [
        "--format=posix",
        "-cf",
        "-",
        "-C",
        staging,
        "database.dump",
        "media.age",
        "contract.json",
      ],
      root,
    );
    const fullArchive = path.join(root, "database-and-media.tar.age");
    tool("/usr/bin/age", ["-r", recipient, "-o", fullArchive], root, tar);
    tar.fill(0);
    await fs.rm(staging, { recursive: true, force: true });
    const recoveredTar = tool(
      "/usr/bin/age",
      ["-d", "-i", identity, fullArchive],
      root,
    );
    const restoredDump = tool(
      "/usr/bin/tar",
      ["-xOf", "-", "database.dump"],
      root,
      recoveredTar,
    );
    recoveredTar.fill(0);
    assert.equal(sha(restoredDump), dumpSha);
    const restoredDumpFile = path.join(root, "synthetic-restored.dump");
    await fs.writeFile(restoredDumpFile, restoredDump, { mode: 0o600 });
    let restoreError;
    // pg_dump deparses BETWEEN to nested AND; reparsing its schema changes constraint AST
    // fingerprints. Never weaken the exact gate. Rebuild accepted schema from the same source
    // and restore fixture data with original IDs/sequences, enforcing every existing trigger/FK.
    // This fixed ordering is specific to the seeded synthetic dataset, not a production importer.
    const toc = tool(
      `/usr/lib/postgresql/${major}/bin/pg_restore`,
      ["--list"],
      root,
      restoredDump,
    ).toString();
    const fixtureOrder = [
      "users",
      "socialUploads",
      "profiles",
      "circles",
      "posts",
      "postVideoPosters",
      "conversations",
      "conversationParticipants",
      "messages",
      "streams",
      "liveChat",
      "stories",
      "contentTakedowns",
    ];
    const lines = toc.split("\n");
    const dataLines = lines.filter((line) => / TABLE DATA /.test(line));
    dataLines.sort((a, b) => {
      const rank = (line) => {
        const name = line.match(/ TABLE DATA \S+ (\S+) /)?.[1];
        const index = fixtureOrder.indexOf(name);
        return index < 0 ? 100 : index;
      };
      return rank(a) - rank(b);
    });
    const tocFile = path.join(root, "restore-data.list");
    await fs.writeFile(
      tocFile,
      [
        ...dataLines,
        ...lines.filter((line) => / SEQUENCE SET /.test(line)),
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    report.restore_schema_strategy =
      "exact-source-replay-then-archive-data-only-with-active-constraints";
    try {
      await withCurrentFeaturePostgres(major, async ({ owner }) => {
        try {
          const config = owner.connectionParameters;
          tool(
            `/usr/lib/postgresql/${major}/bin/pg_restore`,
            [
              "--exit-on-error",
              "--data-only",
              "--use-list",
              tocFile,
              "--no-owner",
              "-h",
              config.host,
              "-p",
              String(config.port),
              "-U",
              "postgres",
              "-d",
              "postgres",
              restoredDumpFile,
            ],
            root,
          );
          const restored = await collectCiphertextSnapshot({
            client: {
              connect: async () => undefined,
              end: async () => undefined,
              query: (query) => owner.query(query),
            },
          });
          assert.deepEqual(restored, snapshot);
          const catalog = (
            await owner.query(
              `SELECT ${FOUNDATION_READINESS_SQL} AS foundation, ${MANDATORY_COLUMNS_READINESS_SQL} AS mandatory LIMIT 1`,
            )
          ).rows[0];
          if (!catalog.foundation) {
            const restoredCatalog = (await owner.query(FOUNDATION_CATALOG_SQL))
              .rows[0].catalog;
            const keys = Object.keys(sourceCatalog).filter(
              (key) =>
                JSON.stringify(sourceCatalog[key]) !==
                JSON.stringify(restoredCatalog[key]),
            );
            const error = new Error("Synthetic catalog mismatch");
            error.code = `catalog_drift_${keys.join("_")}`;
            if (keys.includes("constraints"))
              error.constraint = sourceCatalog.constraints.find(
                (row, index) =>
                  JSON.stringify(row) !==
                  JSON.stringify(restoredCatalog.constraints[index]),
              )?.name;
            throw error;
          }
          assert.deepEqual(catalog, { foundation: true, mandatory: true });
          for (const relation of presentEmptyAuth)
            assert.equal(
              Number(
                (
                  await owner.query(
                    `SELECT count(*) AS count FROM ${relationSql(relation)} LIMIT 1`,
                  )
                ).rows[0].count,
              ),
              0,
            );
          for (const relation of missingOriginalAdminAuth)
            assert.equal(
              (
                await owner.query(
                  "SELECT pg_catalog.to_regclass($1)::text AS relation LIMIT 1",
                  [relationSql(relation)],
                )
              ).rows[0].relation,
              null,
            );
        } catch (error) {
          restoreError = error;
          throw error;
        }
      });
    } catch (error) {
      throw restoreError ?? error;
    }
    restoredDump.fill(0);
    report.archive_sha256 = sha(await fs.readFile(fullArchive));
    report.media_archive_sha256 = sha(await fs.readFile(archiveFile));
    report.objects = snapshot.uploads.length;
    report.references = snapshot.references.length;
    report.current_contract_sha256 =
      buildCurrentRecoveryManifest().contract_sha256;
    report.recreated_empty_auth_relations = presentEmptyAuth;
    report.missing_original_admin_auth_relations = missingOriginalAdminAuth;
    report.full_original_lineage = false;
    report.full_recovery_complete = false;
    report.status = "passed_synthetic_rehearsal";
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    report.disposable_resources_removed = true;
  }
  return report;
}
try {
  const args = process.argv.slice(2);
  if (
    args.length !== 2 ||
    args[0] !== "--pg-major" ||
    !["16", "17"].includes(args[1])
  )
    throw new Error("arguments_invalid");
  process.stdout.write(JSON.stringify(await run(Number(args[1]))) + "\n");
} catch (error) {
  // No URLs, SQL, key material, dumps, output paths or content are logged.
  process.stderr.write(
    JSON.stringify({
      status: "failed",
      category: /^[A-Za-z0-9_]+$/.test(error?.code ?? "")
        ? error.code
        : (error?.name ?? "FixtureFailure"),
      toolFailure: /^synthetic_tool_[a-z_]+_failed$/.test(error?.message ?? "")
        ? error.message
        : null,
      constraint: /^[A-Za-z0-9_]+$/.test(error?.constraint ?? "")
        ? error.constraint
        : null,
      production_access: false,
    }) + "\n",
  );
  process.exitCode = 1;
}
