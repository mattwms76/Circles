import { afterEach, describe, expect, it, vi } from "vitest";
import { storageOperatorDeletion } from "../server/storage";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
const { discardUnusedUpload } = await import("../server/social-service");
const MEDIA =
  "/manus-storage/social-encrypted/7/11111111-1111-4111-8111-111111111111.jpg.enc";

function discardFixture(rows: unknown[][]) {
  const queue = [...rows];
  const remove = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
  const select = vi.fn(() => {
    const result = queue.shift() ?? [];
    const chain = {
      from: () => chain,
      where: () => chain,
      limit: () =>
        Object.assign(Promise.resolve(result), {
          for: () => Promise.resolve(result),
        }),
    };
    return chain;
  });
  const insert = vi.fn(() => ({
    values: () => ({
      onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
    }),
  }));
  const tx = {
    select,
    delete: remove,
    insert,
    // Stories readiness probe: readiness false and schema absent, so the
    // Stories readiness probe: readiness false and schema absent, so the
    // optional story reference check is safely skipped.
    execute: vi
      .fn()
      .mockResolvedValue({ rows: [{ ready: false, present: false }] }),
  };
  mocks.getDb.mockResolvedValue({
    transaction: (run: (value: typeof tx) => Promise<void>) => run(tx),
  });
  return { remove, select };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("B61 retry-safe discard", () => {
  it("returns success for repeated owner discard without deleting again", async () => {
    const fixture = discardFixture([
      [{ id: 1, url: MEDIA, claimedAt: null }],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
    await expect(discardUnusedUpload(7, MEDIA)).resolves.toEqual({
      success: true,
    });
    await expect(discardUnusedUpload(7, MEDIA)).resolves.toEqual({
      success: true,
    });
    expect(fixture.remove).toHaveBeenCalledTimes(1);
  });
  it("returns indistinguishable no-op success for foreign and missing uploads", async () => {
    const fixture = discardFixture([[], []]);
    expect(await discardUnusedUpload(8, MEDIA)).toEqual(
      await discardUnusedUpload(8, MEDIA),
    );
    expect(fixture.remove).not.toHaveBeenCalled();
  });
  it("refuses a permanently claimed upload even if its reference was removed", async () => {
    const fixture = discardFixture([
      [{ id: 1, url: MEDIA, claimedAt: new Date() }],
    ]);
    await expect(discardUnusedUpload(7, MEDIA)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(fixture.remove).not.toHaveBeenCalled();
  });
  it.each(["profile", "circle", "post", "message", "stream"])(
    "refuses a %s reference even when a legacy claim marker is missing",
    async (name) => {
      const kinds = ["profile", "circle", "post", "message", "stream"];
      const references = kinds.map((kind) =>
        kind === name ? [{ id: 2 }] : [],
      );
      const fixture = discardFixture([
        [{ id: 1, url: MEDIA, claimedAt: null }],
        ...references,
      ]);
      await expect(discardUnusedUpload(7, MEDIA)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(fixture.remove).not.toHaveBeenCalled();
    },
  );
  it("rejects noncanonical URLs without consulting the database", async () => {
    await expect(
      discardUnusedUpload(7, "https://example.com/object"),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});

describe("B15 owner-gated deletion adapter", () => {
  it("does not call a supplied deleter without an owner key", async () => {
    const provider = vi.fn().mockResolvedValue({ deleted: true });
    const deletion = storageOperatorDeletion(provider, "");
    expect(deletion.available).toBe(false);
    expect(
      await deletion.deleteObject(
        "synthetic-key",
        new AbortController().signal,
      ),
    ).toBe(false);
    expect(provider).not.toHaveBeenCalled();
  });
  it("does not substitute runtime credentials or invent a provider plugin", async () => {
    vi.stubEnv("BUILT_IN_FORGE_API_KEY", "synthetic-runtime-not-an-operator");
    vi.stubEnv("CIRCLES_STORAGE_OPERATOR_KEY", "");
    expect(storageOperatorDeletion(vi.fn()).available).toBe(false);
    expect(
      storageOperatorDeletion(undefined, "synthetic-operator").available,
    ).toBe(false);
  });
  it("requires explicit confirmed physical absence and passes only the owner key", async () => {
    const provider = vi.fn().mockResolvedValue({ deleted: true });
    const signal = new AbortController().signal;
    const deletion = storageOperatorDeletion(provider, "synthetic-operator");
    expect(deletion.available).toBe(true);
    expect(await deletion.deleteObject("synthetic-key", signal)).toBe(true);
    expect(provider).toHaveBeenCalledWith({
      storageKey: "synthetic-key",
      operatorKey: "synthetic-operator",
      signal,
    });
  });
  it("does not interpret an ambiguous response as deletion confirmation", async () => {
    const deletion = storageOperatorDeletion(
      vi.fn().mockResolvedValue({}),
      "synthetic-operator",
    );
    expect(
      await deletion.deleteObject(
        "synthetic-key",
        new AbortController().signal,
      ),
    ).toBe(false);
  });
  it("propagates provider errors and cancellation for conservative accounting", async () => {
    const provider = vi.fn().mockRejectedValue(new Error("synthetic failure"));
    const deletion = storageOperatorDeletion(provider, "synthetic-operator");
    await expect(
      deletion.deleteObject("synthetic-key", new AbortController().signal),
    ).rejects.toThrow("synthetic failure");
    const abort = new AbortController();
    abort.abort();
    await expect(
      deletion.deleteObject("synthetic-key", abort.signal),
    ).rejects.toThrow();
    expect(provider).toHaveBeenCalledTimes(1);
  });
});
