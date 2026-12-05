import { describe, expect, it, vi } from "vitest";
import type { CirclesDatabase } from "../server/db";
import {
  hasStoryMediaAttachment,
  loadActiveStoryMediaReferences,
} from "../server/story-media-references";
const readiness = vi.hoisted(() => ({ ready: vi.fn() }));
vi.mock("../server/stories-readiness", () => ({
  isStoriesReady: readiness.ready,
}));
function fixture(
  present: boolean | undefined,
  rows: { circleId?: number | null; id?: number }[] = [],
  readable = false,
) {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(rows),
  };
  return {
    execute: vi.fn().mockResolvedValue({
      rows:
        present === undefined ? [] : [{ present, absent: !present, readable }],
    }),
    select: vi.fn(() => chain),
  };
}
describe("Stories media reference safety", () => {
  it("ignores only a verified absent optional schema", async () => {
    readiness.ready.mockResolvedValue(false);
    const db = fixture(false);
    expect(
      await hasStoryMediaAttachment(
        db as unknown as CirclesDatabase,
        "/media/key",
      ),
    ).toBe(false);
    expect(
      await loadActiveStoryMediaReferences(
        db as unknown as CirclesDatabase,
        "/media/key",
      ),
    ).toEqual({ global: false, circleIds: [] });
    expect(db.select).not.toHaveBeenCalled();
  });
  it.each([true, undefined])(
    "does not make objects reclaimable when physical schema is drifted or evidence is absent (%s)",
    async (present) => {
      readiness.ready.mockResolvedValue(false);
      const db = fixture(present);
      await expect(
        hasStoryMediaAttachment(db as unknown as CirclesDatabase, "/media/key"),
      ).rejects.toThrow("Stories physical reference contract");
      await expect(
        loadActiveStoryMediaReferences(
          db as unknown as CirclesDatabase,
          "/media/key",
        ),
      ).rejects.toThrow("Stories reference contract");
    },
  );
  it("retains attachment evidence independently of serving readiness", async () => {
    readiness.ready.mockResolvedValue(false);
    const db = fixture(true, [{ id: 1 }], true);
    expect(
      await hasStoryMediaAttachment(
        db as unknown as CirclesDatabase,
        "/media/key",
      ),
    ).toBe(true);
    expect(db.execute).toHaveBeenCalled();
    await expect(
      loadActiveStoryMediaReferences(
        db as unknown as CirclesDatabase,
        "/media/key",
      ),
    ).rejects.toThrow("Stories reference contract");
  });
  it("returns signed-in-global and bounded unique circle serving identities", async () => {
    readiness.ready.mockResolvedValue(true);
    const db = fixture(
      true,
      [{ circleId: null }, { circleId: 7 }, { circleId: 3 }, { circleId: 7 }],
      true,
    );
    expect(
      await loadActiveStoryMediaReferences(
        db as unknown as CirclesDatabase,
        "/media/key",
      ),
    ).toEqual({ global: true, circleIds: [3, 7] });
  });
});
