import { EventEmitter } from "node:events";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  conversationsInput,
  conversationsPageInput,
  socialRouter,
} from "../server/social-router";
import {
  INBOX_PROJECTION_CONCURRENCY,
  isGeneratedProfileHandle,
  mapInboxBounded,
} from "../shared/inbox-pagination";
import { isCurrentSourceQueryForPath } from "../lib/source-query-invalidation";

// Phase 1: this fake-database suite covers other rules. Teen/Adult separation is tested against
// the real implementation and PostgreSQL in tests/phase1-age-spaces.test.ts.
vi.mock("../server/age-space", () => import("./helpers/age-space-test-double"));
vi.mock("../server/age-gate", () => import("./helpers/age-gate-test-double"));

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  size: vi.fn(),
  normalizedSize: vi.fn(),
  validate: vi.fn(),
  reserve: vi.fn(),
  storage: vi.fn(),
  confirm: vi.fn(),
  record: vi.fn(),
}));
vi.mock("../server/db", () => ({ getDb: mocks.getDb }));
vi.mock("../server/platform-settings", () => ({
  assertPlatformFeature: vi.fn(),
  assertPlatformUploadSizeWithLimit: mocks.size,
  assertPlatformUploadSize: mocks.normalizedSize,
}));
vi.mock("../server/sec27-video-validation", async (original) => ({
  ...(await original<typeof import("../server/sec27-video-validation")>()),
  validateMp4Upload: mocks.validate,
}));
vi.mock("../server/storage", () => ({ storagePut: mocks.storage }));
vi.mock("../server/media-upload-budget", async (original) => ({
  ...(await original<typeof import("../server/media-upload-budget")>()),
  reserveSocialUploadBudget: mocks.reserve,
  confirmSocialUploadPut: mocks.confirm,
}));
vi.mock("../server/social-service", async (original) => ({
  ...(await original<typeof import("../server/social-service")>()),
  encryptSocialMedia: (bytes: Buffer) => bytes,
  recordUpload: mocks.record,
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function request() {
  const req = Object.assign(new EventEmitter(), { aborted: false });
  const res = Object.assign(new EventEmitter(), { writableEnded: false });
  const caller = socialRouter.createCaller({
    user: { id: 7 } as never,
    req: req as never,
    res: res as never,
  });
  return { req, res, caller };
}
const uploadInput = {
  base64: Buffer.from("synthetic mp4 seam bytes").toString("base64"),
  mimeType: "video/mp4",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getDb.mockResolvedValue({});
  mocks.size.mockResolvedValue(20 * 1024 * 1024);
  mocks.normalizedSize.mockResolvedValue(undefined);
  mocks.validate.mockResolvedValue(undefined);
  mocks.reserve.mockImplementation(async (_db, input) => ({
    ...input,
    url: `/manus-storage/${input.storageKey}`,
  }));
  mocks.storage.mockImplementation(async (key) => ({
    key,
    url: `/manus-storage/${key}`,
  }));
  mocks.confirm.mockResolvedValue(undefined);
  mocks.record.mockImplementation(async (_user, input) => ({ url: input.url }));
});

describe("remediation11 cancellation and inbox contracts", () => {
  it.each(["database", "size", "validation"])(
    "cancellation during %s await does not reserve or transfer",
    async (stage) => {
      const wait = deferred<unknown>();
      const entered = deferred<void>();
      const target =
        stage === "database"
          ? mocks.getDb
          : stage === "size"
            ? mocks.size
            : mocks.validate;
      target.mockImplementationOnce(() => {
        entered.resolve();
        return wait.promise;
      });
      const { req, res, caller } = request();
      const operation = caller.upload(uploadInput);
      const rejection = expect(operation).rejects.toMatchObject({
        code: "CLIENT_CLOSED_REQUEST",
      });
      await entered.promise;
      req.emit("aborted");
      wait.resolve(
        stage === "database"
          ? {}
          : stage === "size"
            ? 20 * 1024 * 1024
            : undefined,
      );
      await rejection;
      expect(mocks.reserve).not.toHaveBeenCalled();
      expect(mocks.storage).not.toHaveBeenCalled();
      expect(mocks.confirm).not.toHaveBeenCalled();
      expect(mocks.record).not.toHaveBeenCalled();
      expect(req.listenerCount("aborted")).toBe(0);
      expect(res.listenerCount("close")).toBe(0);
    },
  );
  it("cancellation during normalized-image size recheck prevents encryption reservation and transfer", async () => {
    const bytes = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "red" },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    const wait = deferred<void>();
    const entered = deferred<void>();
    mocks.normalizedSize.mockImplementationOnce(() => {
      entered.resolve();
      return wait.promise;
    });
    const { req, caller } = request();
    const operation = caller.upload({
      base64: bytes.toString("base64"),
      mimeType: "image/png",
    });
    const rejection = expect(operation).rejects.toMatchObject({
      code: "CLIENT_CLOSED_REQUEST",
    });
    await entered.promise;
    req.emit("aborted");
    wait.resolve();
    await rejection;
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.storage).not.toHaveBeenCalled();
  });
  it("pre-aborted uploads perform no asynchronous work", async () => {
    const { req, caller } = request();
    req.aborted = true;
    await expect(caller.upload(uploadInput)).rejects.toMatchObject({
      code: "CLIENT_CLOSED_REQUEST",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });
  it("cancellation during reservation prevents transfer but conservatively retains its committed charge", async () => {
    const wait = deferred<unknown>();
    const entered = deferred<void>();
    let admitted: { storageKey: string };
    mocks.reserve.mockImplementationOnce((_db, input) => {
      admitted = input;
      entered.resolve();
      return wait.promise;
    });
    const { res, caller } = request();
    const operation = caller.upload(uploadInput);
    const rejection = expect(operation).rejects.toMatchObject({
      code: "CLIENT_CLOSED_REQUEST",
    });
    await entered.promise;
    res.emit("close");
    wait.resolve({
      ...admitted!,
      url: `/manus-storage/${admitted!.storageKey}`,
    });
    await rejection;
    expect(mocks.reserve).toHaveBeenCalledTimes(1);
    expect(mocks.storage).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
  it("ambiguous started PUT failures never claim successful metadata or refund", async () => {
    mocks.storage.mockRejectedValue(new Error("ambiguous provider response"));
    await expect(request().caller.upload(uploadInput)).rejects.toThrow(
      "ambiguous provider response",
    );
    expect(mocks.reserve).toHaveBeenCalledTimes(1);
    expect(mocks.storage).toHaveBeenCalledTimes(1);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("reserved generated handles are case-insensitive, including fallback namespace", () => {
    for (const handle of ["member-7", "@MEMBER-99", "member-7-abc"])
      expect(isGeneratedProfileHandle(handle)).toBe(true);
    expect(isGeneratedProfileHandle("ordinary-handle")).toBe(false);
  });
  it("projection concurrency remains four and preserves all 503 outputs in input order", async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 503 }, (_, index) => index);
    const mapped = await mapInboxBounded(
      items,
      INBOX_PROJECTION_CONCURRENCY,
      async (index) => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, index % 2));
        active--;
        return index * 2;
      },
    );
    expect(peak).toBe(4);
    expect(mapped).toEqual(items.map((index) => index * 2));
  });
  it("a projection failure waits for started work to settle and admits no further work", async () => {
    const wait = deferred<void>();
    const entered = deferred<void>();
    const started: number[] = [];
    let completed = false;
    const work = mapInboxBounded([0, 1, 2, 3, 4, 5], 2, async (index) => {
      started.push(index);
      if (index === 0) {
        entered.resolve();
        await Promise.resolve();
        throw new Error("projection failed");
      }
      await wait.promise;
      completed = true;
      return index;
    });
    const rejection = expect(work).rejects.toThrow("projection failed");
    await entered.promise;
    await Promise.resolve();
    expect(completed).toBe(false);
    expect(started).toEqual([0, 1]);
    wait.resolve();
    await rejection;
    expect(completed).toBe(true);
    expect(started).toEqual([0, 1]);
  });
  it("requires a positive exact-thread identifier in the actual router input type", () => {
    expect(conversationsInput.safeParse(undefined).success).toBe(false);
    expect(conversationsInput.safeParse({}).success).toBe(false);
    expect(conversationsInput.safeParse({ conversationId: 0 }).success).toBe(
      false,
    );
    expect(conversationsInput.safeParse({ conversationId: 20 }).success).toBe(
      true,
    );
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("page input bounds and viewer affinity reject before data work", async () => {
    expect(conversationsPageInput.safeParse({ limit: 51 }).success).toBe(false);
    expect(conversationsPageInput.safeParse({ limit: 0 }).success).toBe(false);
    expect(conversationsPageInput.safeParse({}).success).toBe(true);
    await expect(
      request().caller.conversationsPage({ viewerScope: 8 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("ordinary source refresh recognizes the current actor's live page but excludes history and foreign actors", () => {
    const key = (input: object) => [
      ["social", "conversationsPage"],
      { type: "query", input },
    ];
    expect(
      isCurrentSourceQueryForPath(key({ viewerScope: 7 }), "/messages", 7),
    ).toBe(true);
    expect(
      isCurrentSourceQueryForPath(key({ viewerScope: 8 }), "/messages", 7),
    ).toBe(false);
    expect(
      isCurrentSourceQueryForPath(
        key({ viewerScope: 7, cursor: {} }),
        "/messages",
        7,
      ),
    ).toBe(false);
  });
});
