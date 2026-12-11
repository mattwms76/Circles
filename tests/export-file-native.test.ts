import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
  exists: false,
  delete: vi.fn(),
  create: vi.fn(),
  write: vi.fn(),
  uri: "file:///cache/circles-my-data.json",
}));

vi.mock("expo-sharing", () => ({
  isAvailableAsync: mocks.isAvailableAsync,
  shareAsync: mocks.shareAsync,
}));

vi.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: class {
    exists = mocks.exists;
    uri = mocks.uri;
    delete = mocks.delete;
    create = mocks.create;
    write = mocks.write;
    constructor(dir: unknown, name: string) {
      // Matches expo-file-system File(directory, name) so `new File(...)` is valid.
      void dir;
      void name;
    }
  },
}));

const { shareExportFile } = await import("../lib/export-file.native");

describe("native data-export share", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exists = false;
    mocks.isAvailableAsync.mockResolvedValue(true);
    mocks.shareAsync.mockResolvedValue(undefined);
  });

  it("shares a JSON cache file through expo-sharing on Android and iOS", async () => {
    await expect(
      shareExportFile("circles-my-data.json", '{"ok":true}'),
    ).resolves.toBe(true);
    expect(mocks.create).toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledWith('{"ok":true}');
    expect(mocks.shareAsync).toHaveBeenCalledWith(mocks.uri, {
      mimeType: "application/json",
      dialogTitle: "circles-my-data.json",
      UTI: "public.json",
    });
    expect(mocks.delete).toHaveBeenCalledTimes(1);
  });

  it("removes the temporary cache file even if sharing throws", async () => {
    mocks.shareAsync.mockRejectedValueOnce(new Error("cancelled"));
    await expect(
      shareExportFile("circles-my-data.json", '{"ok":true}'),
    ).resolves.toBe(false);
    expect(mocks.delete).toHaveBeenCalledTimes(1);
  });

  it("returns false when sharing is unavailable so the caller can fall back to text", async () => {
    mocks.isAvailableAsync.mockResolvedValue(false);
    await expect(shareExportFile("circles-my-data.json", "{}")).resolves.toBe(
      false,
    );
    expect(mocks.shareAsync).not.toHaveBeenCalled();
  });
});
