import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import * as i18n from "../lib/i18n";

const { runScenario } = createRequire(import.meta.url)(
  "./provider-harness.cjs",
) as {
  runScenario: (
    mode: string,
    options?: { i18n?: unknown },
  ) => Promise<{
    cacheCalls: number;
    remoteRequests: number;
    orphanedBarrier: boolean;
  }>;
};

describe("AUTH-02/MEDIA-01 actual provider generation-owned privacy cleanup", () => {
  it.each(["success", "purge-failure", "replacement-failure"])(
    "does not orphan recovery on %s, and preserves restart/admission fences",
    async (mode) => {
      const result = await runScenario(mode, { i18n });
      expect(result.remoteRequests).toBe(1);
      expect(result.orphanedBarrier).toBe(false);
      expect(result.cacheCalls).toBeGreaterThanOrEqual(2);
    },
  );
});
