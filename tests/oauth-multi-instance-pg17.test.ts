import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const enabled = process.env.CIRCLES_OAUTH_LOCAL_PG17 === "1";
describe.skipIf(!enabled)(
  "shared OAuth across independent API processes / disposable PG17",
  () => {
    it("persists web/native state and sessions, rejects replay/expiry, and cleans up", () => {
      const output = execFileSync(
        process.execPath,
        ["scripts/run-oauth-multi-instance-pg17.mjs"],
        {
          cwd: process.cwd(),
          env: {
            HOME: process.env.HOME,
            TMPDIR: process.env.TMPDIR,
            PATH: process.env.PATH,
            LANG: "C.UTF-8",
            NODE_ENV: "test",
            CIRCLES_OAUTH_LOCAL_PG17: "1",
            ...(process.env.CIRCLES_PG17_BIN
              ? { CIRCLES_PG17_BIN: process.env.CIRCLES_PG17_BIN }
              : {}),
          },
          encoding: "utf8",
          timeout: 180000,
          maxBuffer: 256 * 1024,
        },
      );
      const lines = output.trim().split("\n");
      const evidence = JSON.parse(lines[lines.length - 1]);
      expect(evidence).toMatchObject({
        passed: true,
        cases: 12,
        postgres_major: 17,
        independent_processes: true,
        production_access: false,
        provider_exchanges: 4,
        cleanup: {
          api_processes_stopped: true,
          postgres_stopped: true,
          fixture_removed: true,
        },
      });
    }, 180000);
  },
);
