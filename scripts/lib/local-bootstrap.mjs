import { Buffer } from "node:buffer";
import { constants, closeSync, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

const MAX_ENV_BYTES = 64 * 1024;
const EXCLUDED_DATABASE_KEYS = new Set([
  "DATABASE_URL",
  "DRIZZLE_DATABASE_URL",
]);

/**
 * Development only: load the project-local protected .env before eager API imports.
 * Never follow a symlink, read an unowned/shared file, override injected values (even
 * empty ones), or admit administrative legacy database settings to the API.
 * Missing .env is valid for injected environments; malformed protection fails closed.
 * @param {string} projectDir
 * @param {Record<string, string | undefined>} environment
 */
export function loadLocalApiEnvironment(projectDir, environment = process.env) {
  const file = path.join(path.resolve(projectDir), ".env");
  let descriptor;
  try {
    // O_NONBLOCK also makes a malicious FIFO fail inspection instead of hanging open.
    descriptor = openSync(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const entry = fstatSync(descriptor);
    if (
      !entry.isFile() ||
      entry.size > MAX_ENV_BYTES ||
      (entry.mode & 0o077) !== 0 ||
      typeof process.getuid !== "function" ||
      entry.uid !== process.getuid()
    ) {
      throw new Error("Unprotected local environment");
    }
    // Read at most one byte beyond the cap even if the regular file grows after inspection.
    const bytes = Buffer.alloc(MAX_ENV_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(
        descriptor,
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (count === 0) break;
      length += count;
    }
    if (length > MAX_ENV_BYTES) throw new Error("Oversized local environment");
    const parsed = parse(bytes.subarray(0, length).toString("utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (!EXCLUDED_DATABASE_KEYS.has(key) && environment[key] === undefined) {
        environment[key] = value;
      }
    }
  } catch (error) {
    if (error?.code !== "ENOENT") {
      // Do not include a path, parse input or underlying potentially secret-bearing error.
      throw new Error(
        "Local API .env must be an owned regular file with mode 0600 and at most 64 KiB",
      );
    }
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
  for (const key of EXCLUDED_DATABASE_KEYS) delete environment[key];
  environment.DOTENV_CONFIG_PATH = "/dev/null";
}
