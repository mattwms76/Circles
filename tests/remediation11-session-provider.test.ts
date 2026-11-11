import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { runScenario } = createRequire(import.meta.url)(
  "./remediation11-provider-harness.cjs",
) as {
  runScenario: (mode: string) => Promise<{
    cacheCalls: number;
    remoteRequests: number;
    orphanedBarrier: boolean;
  }>;
};

describe("AUTH-02/MEDIA-01 actual provider generation-owned privacy cleanup", () => {
  it.each(["success", "purge-failure", "replacement-failure"])(
    "does not orphan recovery on %s, and preserves restart/admission fences",
    async (mode) => {
      const result = await runScenario(mode);
      expect(result.remoteRequests).toBe(1);
      expect(result.orphanedBarrier).toBe(false);
      expect(result.cacheCalls).toBeGreaterThanOrEqual(2);
    },
  );
});
