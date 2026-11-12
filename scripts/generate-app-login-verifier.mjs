#!/usr/bin/env node
/** Offline only: no network, .env or inherited credential is ever read. */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function main() {
  const args = process.argv.slice(2);
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (
      !["--output-dir", "--host", "--port"].includes(args[i]) ||
      !args[i + 1] ||
      options.has(args[i])
    ) {
      throw new Error(
        "Expected --output-dir PRIVATE_DIRECTORY --host HOST --port PORT",
      );
    }
    options.set(args[i], args[i + 1]);
  }
  const host = options.get("--host");
  const port = options.get("--port");
  if (
    !options.get("--output-dir") ||
    !host ||
    !port ||
    !/^\d{1,5}$/.test(port) ||
    Number(port) < 1 ||
    Number(port) > 65535
  ) {
    throw new Error(
      "Explicit private output directory, host and port required",
    );
  }
  const local = host === "127.0.0.1";
  const direct = host === "db.vvclcsqletcxzoaayqzq.supabase.co";
  const pooler = host === "aws-0-eu-west-1.pooler.supabase.com";
  if ((!local && !direct && !pooler) || (!local && port !== "5432")) {
    throw new Error(
      "Only a disposable loopback or the reviewed project endpoint is supported",
    );
  }
  const directory = resolve(options.get("--output-dir"));
  // Exclusive new directory: refuse symlinks, existing paths and accidental credential overwrite.
  mkdirSync(directory, { mode: 0o700 });
  if (
    !lstatSync(directory).isDirectory() ||
    lstatSync(directory).isSymbolicLink()
  ) {
    throw new Error("Private output directory required");
  }
  chmodSync(directory, 0o700);
  const password = randomBytes(48).toString("base64url");
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, 32768, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest("base64");
  const serverKey = createHmac("sha256", salted)
    .update("Server Key")
    .digest("base64");
  const verifier = `SCRAM-SHA-256$32768:${salt.toString("base64")}$${storedKey}:${serverKey}`;
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const migration = readFileSync(
    join(root, "operations/migrations/0032_circles_app_login_activation.sql"),
    "utf8",
  );
  const verifierSql = `-- PRIVATE: precomputed verifier only; approval remains a separate owner action.\nSET circles.app_login_scram_verifier = '${verifier}';\n${migration}\nRESET circles.app_login_scram_verifier;\n`;
  const username = pooler
    ? "circles_app_login.vvclcsqletcxzoaayqzq"
    : "circles_app_login";
  const url = `postgresql://${username}:${encodeURIComponent(password)}@${host}:${port}/postgres?sslmode=${local ? "disable" : "verify-full"}\n`;
  const sqlFile = join(directory, "verifier.sql");
  const connectionFile = join(directory, "connection.txt");
  try {
    writeFileSync(sqlFile, verifierSql, { mode: 0o600, flag: "wx" });
    writeFileSync(connectionFile, url, { mode: 0o600, flag: "wx" });
  } catch {
    for (const filename of [sqlFile, connectionFile]) {
      try {
        unlinkSync(filename);
      } catch {
        /* Best-effort removal of incomplete private output. */
      }
    }
    throw new Error("Private credential output failed");
  }
  // Intentionally no stdout/stderr on success. Secrets exist only in these two private files.
}
try {
  main();
} catch {
  process.stderr.write(
    "Offline credential preparation failed; check arguments and a new private output directory.\n",
  );
  process.exitCode = 1;
}
