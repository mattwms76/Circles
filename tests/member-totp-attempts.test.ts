import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetMemberTotpSchemaProbe,
  verifyMemberTotpEnrollment,
} from "../server/member-totp";

const harness = vi.hoisted(() => ({
  secret: "JBSWY3DPEHPK3PXP",
}));

vi.mock("../server/db", () => ({
  getDb: async () => ({
    execute: async () => ({ rows: [{ ready: true }] }),
    transaction(run: (tx: unknown) => Promise<unknown>) {
      const tx = {
        execute: async () => ({ rows: [{ ready: true }] }),
        select() {
          const builder = {
            from: () => builder,
            where: () => builder,
            limit: () => builder,
            for: async () => [
              {
                userId: 1,
                secret: harness.secret,
                verifiedAt: null,
              },
            ],
          };
          return builder;
        },
        update() {
          return { set: () => ({ where: async () => undefined }) };
        },
      };
      return run(tx);
    },
  }),
}));

describe("member authenticator code attempts", () => {
  beforeEach(() => {
    resetMemberTotpSchemaProbe();
  });

  it("stops accepting guesses after eight tries in the window", async () => {
    const userId = 700_000_000 + Math.floor(Math.random() * 1_000_000);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await expect(
        verifyMemberTotpEnrollment(userId, "000000"),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      verifyMemberTotpEnrollment(userId, "000000"),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });
});
