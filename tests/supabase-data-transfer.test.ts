import { createRequire } from "node:module";
import { connect } from "node:net";
import { describe, expect, it, vi } from "vitest";
import {
  buildSourcePageQuery,
  buildTargetPageQuery,
  beginSourceSnapshot,
  canonicalRow,
  createMigrationSummary,
  emptyDigest,
  getMySqlSourceConnectionOptions,
  normalizeCell,
  parseCliArguments,
  resetIdentity,
  runMigration,
  sourceEngineForVersion,
  WRITE_PAUSE_ACKNOWLEDGEMENT,
} from "../scripts/migrate-to-supabase.mjs";
import {
  DATA_MIGRATION_COLUMNS,
  DATA_MIGRATION_KEY,
  LEGACY_TABLES,
  PRIVATE_SCHEMA,
  SOURCE_TREE,
} from "../scripts/supabase-data-manifest.mjs";

// Exercise the installed driver's normalization, not just a mocked option shape.
const mysql = createRequire(import.meta.url)("mysql2");

describe("migration MySQL source transport", () => {
  const sourceUrl =
    "mysql://source%40user:synthetic%3Apassword@db.example.invalid:3307/circles%2Dsource";

  it.each(["mysql:", "mysql2:"])(
    "forces verified TLS for a remote %s source even without URI SSL options",
    (protocol) => {
      const options = getMySqlSourceConnectionOptions({
        DATABASE_URL: sourceUrl.replace("mysql:", protocol),
      });
      expect(options).toEqual({
        host: "db.example.invalid",
        port: 3307,
        user: "source@user",
        password: "synthetic:password",
        database: "circles-source",
        ssl: {
          rejectUnauthorized: true,
          verifyIdentity: true,
          minVersion: "TLSv1.2",
        },
        dateStrings: true,
        connectTimeout: 30_000,
      });
      expect(new mysql.ConnectionConfig(options).ssl).toEqual(options.ssl);
    },
  );

  it.each([
    ["ssl", "false"],
    ["ssl", "null"],
    ["ssl", "0"],
    ["ssl", ""],
    ["ssl", '{"rejectUnauthorized":false,"verifyIdentity":false}'],
    ["ssl", '{"ca":"untrusted","minVersion":"TLSv1"}'],
    ["sslmode", "disable"],
    ["rejectUnauthorized", "false"],
    ["verifyIdentity", "false"],
    ["flags", "-SSL"],
    ["host", "127.0.0.1"],
    ["socketPath", "/tmp/synthetic-mysql.sock"],
    ["stream", '{"host":"127.0.0.1"}'],
    ["uri", "mysql://different.invalid/other?ssl=false"],
    ["debug", "true"],
    ["dateStrings", "false"],
    ["connectTimeout", "0"],
    ["multipleStatements", "true"],
  ])(
    "ignores URI %s=%s rather than allowing a TLS/transport/logging override",
    (key, value) => {
      const options = getMySqlSourceConnectionOptions({
        DATABASE_URL: `${sourceUrl}?${new URLSearchParams([[key, value]])}`,
      });
      expect(options).toEqual(
        getMySqlSourceConnectionOptions({ DATABASE_URL: sourceUrl }),
      );
      const config = new mysql.ConnectionConfig(options);
      expect(config.ssl.rejectUnauthorized).toBe(true);
      expect(config.ssl.verifyIdentity).toBe(true);
      expect(config.ssl.minVersion).toBe("TLSv1.2");
      expect(config.host).toBe("db.example.invalid");
      expect(config.debug).toBeUndefined();
      expect(config.socketPath).toBeUndefined();
      expect(config.stream).toBeUndefined();
      expect(config.multipleStatements).toBe(false);
      expect(options).not.toHaveProperty("uri");
    },
  );

  it.each([
    ["127.0.0.1", "127.0.0.1"],
    ["[::1]", "::1"],
    ["localhost", "127.0.0.1"],
    ["LOCALHOST", "127.0.0.1"],
  ])(
    "pins plaintext %s to the literal loopback %s and ignores redirect options",
    (hostname, pinnedHost) => {
      const query = new URLSearchParams({
        host: "remote.example.invalid",
        uri: "mysql://remote.example.invalid/other?ssl=false",
        socketPath: "/tmp/synthetic-mysql.sock",
        stream: '{"host":"remote.example.invalid"}',
        debug: "true",
      });
      const options = getMySqlSourceConnectionOptions({
        DATABASE_URL: `mysql://synthetic:password@${hostname}/circles?${query}`,
      });
      const config = new mysql.ConnectionConfig(options);
      expect(config.host).toBe(pinnedHost);
      expect(config.port).toBe(3306);
      expect(config.ssl).toBe(false);
      expect(config.socketPath).toBeUndefined();
      expect(config.stream).toBeUndefined();
      expect(config.debug).toBeUndefined();
      expect(options).not.toHaveProperty("uri");
    },
  );

  it.each([
    "localhost.example.invalid",
    "localhost.",
    "db.localhost",
    "127.0.0.1.example.invalid",
    "127.1",
  ])("does not give %s a DNS-based plaintext exception", (hostname) => {
    expect(
      getMySqlSourceConnectionOptions({
        DATABASE_URL: `mysql://synthetic:password@${hostname}/circles?ssl=false`,
      }).ssl,
    ).toMatchObject({ rejectUnauthorized: true, verifyIdentity: true });
  });

  it.each([
    "127.0.0.2",
    "0.0.0.0",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.1.1",
    "203.0.113.1",
    "[::]",
    "[::ffff:127.0.0.1]",
    "[2001:db8::1]",
  ])(
    "rejects non-allowlisted IP %s instead of using mysql2's ambiguous TLS identity",
    (hostname) => {
      expect(() =>
        getMySqlSourceConnectionOptions({
          DATABASE_URL: `mysql://synthetic:password@${hostname}/circles?ssl=false`,
        }),
      ).toThrow("legacy_mysql_tls_hostname_required");
    },
  );

  it.each([
    "not-a-url-with-synthetic-password",
    "postgres://synthetic:password@db.example.invalid/circles",
    "mysql:///circles",
    "mysql://synthetic:%ZZ@db.example.invalid/circles",
    "mysql://synthetic:password@db.example.invalid:0/circles",
  ])(
    "rejects invalid source configuration without returning its contents (%#)",
    (url) => {
      expect(() =>
        getMySqlSourceConnectionOptions({ DATABASE_URL: url }),
      ).toThrow(/^legacy_mysql_database_url_invalid$/);
    },
  );

  it.each(["preflight", "apply", "verify"])(
    "uses the hardened config and redacts source driver errors in %s mode",
    async (mode) => {
      const createConnection = vi.fn(async (_options: object) => {
        throw new Error(`synthetic driver error containing ${sourceUrl}`);
      });
      await expect(
        runMigration(
          { mode, acknowledgement: WRITE_PAUSE_ACKNOWLEDGEMENT },
          {
            env: { DATABASE_URL: `${sourceUrl}?ssl=false&debug=true` },
            mysqlModule: { createConnection },
          },
        ),
      ).rejects.toThrow(/^legacy_mysql_connection_failed$/);
      expect(createConnection).toHaveBeenCalledOnce();
      expect(createConnection.mock.calls[0][0]).toEqual(
        getMySqlSourceConnectionOptions({ DATABASE_URL: sourceUrl }),
      );
    },
  );

  it("makes the real mysql2 handshake reject a plaintext-only peer before sending credentials", async () => {
    const connections = new Set<any>();
    const streams = new Set<ReturnType<typeof connect>>();
    const authCallback = vi.fn();
    let receivedClientBytes = 0;
    let driverErrorCode: string | undefined;
    // All sockets stay on local loopback. Only the TLS policy/identity is remote.
    const server = mysql.createServer((connection: any) => {
      connections.add(connection);
      connection.on("error", () => {});
      connection.stream.on("data", (data: Buffer) => {
        receivedClientBytes += data.length;
      });
      connection.serverHandshake({
        protocolVersion: 10,
        serverVersion: "8.0.36-synthetic",
        connectionId: 1,
        statusFlags: 2,
        characterSet: 45,
        // PROTOCOL_41, SECURE_CONNECTION, PLUGIN_AUTH, LONG_PASSWORD; no SSL.
        capabilityFlags: 0x0200 | 0x8000 | 0x80000 | 0x01,
        authCallback,
      });
    });
    try {
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const port = server._server.address().port;
      await expect(
        runMigration(
          { mode: "preflight" },
          {
            env: { DATABASE_URL: `${sourceUrl}?ssl=false&debug=true` },
            mysqlModule: {
              createConnection: async (options: object) => {
                const connection = mysql.createConnection({
                  ...options,
                  stream: () => {
                    const socket = connect({ host: "127.0.0.1", port });
                    streams.add(socket);
                    return socket;
                  },
                });
                try {
                  return await connection.promise().connect();
                } catch (error) {
                  driverErrorCode = (error as { code?: string }).code;
                  throw error;
                }
              },
            },
          },
        ),
      ).rejects.toThrow(/^legacy_mysql_connection_failed$/);
      expect(driverErrorCode).toBe("HANDSHAKE_NO_SSL_SUPPORT");
      expect(receivedClientBytes).toBe(0);
      expect(authCallback).not.toHaveBeenCalled();
    } finally {
      for (const socket of streams) socket.destroy();
      for (const connection of connections) connection.destroy();
      await new Promise<void>((resolve) => server.close(resolve));
    }
  });
});

describe("Supabase data-transfer guardrails", () => {
  it("has a complete explicit legacy application inventory and excludes only the historical Drizzle journal", () => {
    const names = LEGACY_TABLES.map((table) => table.name);
    expect(names).toEqual([
      "users",
      "profiles",
      "circles",
      "memberships",
      "posts",
      "reactions",
      "bookmarks",
      "comments",
      "conversations",
      "conversationParticipants",
      "messages",
      "follows",
      "reports",
      "socialUploads",
      "socialSeedMarkers",
      "applicationSessions",
      "streams",
      "activeHostLeases",
      "liveViewers",
      "liveSignals",
      "liveChat",
    ]);
    expect(names).not.toContain("__drizzle_migrations");
    expect(PRIVATE_SCHEMA).toBe("circles_app");
    expect(DATA_MIGRATION_KEY).toBe("circles-mysql-to-supabase-v1");
    expect(DATA_MIGRATION_COLUMNS).toEqual([
      "key",
      "sourceTree",
      "completedAt",
      "summary",
    ]);
    expect(SOURCE_TREE).toMatch(/^manifest-sha256:[a-f0-9]{64}$/);
  });

  it("preserves durable sessions, seed markers, uploads, message watermarks, and all live context columns", () => {
    const columns = Object.fromEntries(
      LEGACY_TABLES.map((table) => [table.name, table.columns]),
    );
    expect(columns.applicationSessions).toEqual([
      "sessionFingerprint",
      "userOpenId",
      "appId",
      "expiresAt",
      "revokedAt",
      "createdAt",
    ]);
    expect(columns.socialSeedMarkers).toEqual(["key", "completedAt"]);
    expect(columns.socialUploads).toContain("storageKey");
    expect(columns.conversationParticipants).toContain("lastReadMessageId");
    expect(columns.liveViewers).toEqual([
      "streamId",
      "userId",
      "joinedAt",
      "lastSeenAt",
      "generation",
      "leftAt",
    ]);
    expect(columns.liveSignals).toEqual([
      "id",
      "streamId",
      "fromId",
      "toId",
      "kind",
      "fromGeneration",
      "toGeneration",
      "payload",
      "createdAt",
    ]);
    expect(columns.streams).toContain("hostGeneration");
    expect(columns.activeHostLeases).toEqual([
      "hostId",
      "streamId",
      "lastHeartbeatAt",
    ]);
  });

  it("requires exactly one explicit mode and a write-pause acknowledgement for apply", () => {
    expect(() => parseCliArguments([])).toThrow("exactly_one_mode_required");
    expect(() => parseCliArguments(["--preflight", "--verify"])).toThrow(
      "exactly_one_mode_required",
    );
    expect(() => parseCliArguments(["--apply"])).toThrow(
      "write_pause_acknowledgement_required",
    );
    expect(() =>
      parseCliArguments([
        "--verify",
        `--acknowledge-write-pause=${WRITE_PAUSE_ACKNOWLEDGEMENT}`,
      ]),
    ).toThrow("write_pause_acknowledgement_only_valid_for_apply");
    expect(
      parseCliArguments([
        "--apply",
        `--acknowledge-write-pause=${WRITE_PAUSE_ACKNOWLEDGEMENT}`,
        "--batch-size=17",
      ]),
    ).toMatchObject({ mode: "apply", batchSize: 17 });
    expect(() =>
      parseCliArguments(["--preflight", "--batch-size=501"]),
    ).toThrow("batch_size_out_of_range");
  });

  it("uses documented normal START TRANSACTION for TiDB and never claims its READ ONLY syntax enforces writes", async () => {
    const commands: string[] = [];
    const source = {
      query: async ({ sql }: { sql: string }) => {
        commands.push(sql);
        if (sql === "SELECT VERSION() AS version")
          return [[{ version: "8.0.11-TiDB-v8.5.3-serverless" }], []];
        return [{ affectedRows: 0 }, []];
      },
    };
    await expect(beginSourceSnapshot(source)).resolves.toEqual({
      engine: "tidb",
      snapshotBegin: "START TRANSACTION",
    });
    expect(commands).toEqual([
      "SELECT VERSION() AS version",
      "SET time_zone = '+00:00'",
      "SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ",
      "START TRANSACTION",
    ]);
    expect(commands.join(" ")).not.toContain("READ ONLY");
    expect(sourceEngineForVersion("8.0.11-TiDB-v8.5.3-serverless")).toBe(
      "tidb",
    );
  });

  it("uses MySQL consistent-snapshot read-only syntax only for non-TiDB sources", async () => {
    const commands: string[] = [];
    const source = {
      query: async ({ sql }: { sql: string }) => {
        commands.push(sql);
        if (sql === "SELECT VERSION() AS version")
          return [[{ version: "8.0.36" }], []];
        return [{ affectedRows: 0 }, []];
      },
    };
    await expect(beginSourceSnapshot(source)).resolves.toEqual({
      engine: "mysql",
      snapshotBegin: "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY",
    });
    expect(commands.at(-1)).toBe(
      "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY",
    );
  });

  it("uses fixed-column bounded keyset pages rather than data exports or offsets", () => {
    const source = buildSourcePageQuery("liveViewers", [3, 4], 23);
    expect(source.sql).toContain(
      "SELECT `streamId`, `userId`, `joinedAt`, `lastSeenAt`, `generation`, `leftAt`",
    );
    expect(source.sql).toContain(
      "(`streamId` > ?) OR (`streamId` = ? AND `userId` > ?)",
    );
    expect(source.sql).toContain("LIMIT ?");
    expect(source.values).toEqual([3, 3, 4, 23]);

    const target = buildTargetPageQuery("conversationParticipants", [11], 23);
    expect(target.sql).toContain(
      'FROM "circles_app"."conversationParticipants"',
    );
    expect(target.sql).toContain('WHERE "id" > $1');
    expect(target.sql).toContain("LIMIT $2");
    expect(target.values).toEqual([11, 23]);
  });

  it("canonicalizes source UTC timestamp text and target Date values identically", () => {
    const users = LEGACY_TABLES.find((table) => table.name === "users")!;
    const source = {
      id: 7,
      openId: "synthetic-open-id",
      name: null,
      email: null,
      loginMethod: "oauth",
      role: "user",
      createdAt: normalizeCell("createdAt", "2026-10-22 12:34:56"),
      updatedAt: normalizeCell("updatedAt", "2026-10-22 12:34:56"),
      lastSignedIn: normalizeCell("lastSignedIn", "2026-10-22 12:34:56"),
    };
    const target = {
      ...source,
      createdAt: new Date("2026-10-22T12:34:56.000Z"),
      updatedAt: new Date("2026-10-22T12:34:56.000Z"),
      lastSignedIn: new Date("2026-10-22T12:34:56.000Z"),
    };
    expect(canonicalRow(users, source)).toBe(canonicalRow(users, target));
  });

  it("requires every manifest table before recording a completion summary", () => {
    const complete = Object.fromEntries(
      LEGACY_TABLES.map((table) => [table.name, emptyDigest()]),
    );
    const summary = createMigrationSummary(complete);
    expect(summary.totalRows).toBe(0);
    expect(Object.keys(summary.tables)).toHaveLength(21);
    delete complete.users;
    expect(() => createMigrationSummary(complete)).toThrow(
      "invalid_table_summary",
    );
  });
});

it("casts identity lookup parameters explicitly and restores the next numeric ID", async () => {
  const queries: { text: string; values: unknown[] }[] = [];
  const target = {
    query: async (query: { text: string; values: unknown[] }) => {
      queries.push(query);
      if (query.text.includes("pg_get_serial_sequence")) {
        return { rows: [{ sequence_name: "circles_app.users_id_seq" }] };
      }
      if (query.text.includes("COUNT(*)")) {
        return { rows: [{ count: "5", maximum: "5" }] };
      }
      return { rows: [] };
    },
  };
  await resetIdentity(
    target,
    LEGACY_TABLES.find((table) => table.name === "users")!,
  );
  expect(queries[0].text).toContain(
    "format('%I.%I', $1::text, $2::text), $3::text",
  );
  expect(queries[0].values).toEqual(["circles_app", "users", "id"]);
  expect(queries[2].values).toEqual(["circles_app.users_id_seq", 5, true]);
});
