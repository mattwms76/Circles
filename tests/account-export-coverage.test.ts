import { describe, expect, it } from "vitest";
import { getTableConfig, PgTable, type AnyPgTable } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import * as core from "../drizzle/schema";
import * as activity from "../drizzle/activity-schema";
import * as live from "../drizzle/live-schema";
import * as graduation from "../drizzle/graduation-schema";
import * as mediaBudget from "../drizzle/media-upload-budget-schema";
import * as memberFeatures from "../drizzle/member-features-schema";
import * as moderation from "../drizzle/moderation-schema";
import * as receipts from "../drizzle/post-publish-receipt-schema";
import * as safety from "../drizzle/safety-schema";
import * as sessions from "../drizzle/session-schema";
import * as stories from "../drizzle/stories-schema";
import {
  EXCLUDED_TABLES,
  EXPORT_SECTIONS,
  tableId,
} from "../server/account-data-registry";
import {
  collectFullExport,
  MAX_EXPORT_PAGES_PER_SECTION,
} from "../lib/account-export";

/** Column names that point at a person. A table with one of these holds data about someone. */
const USER_COLUMNS = new Set([
  "userId",
  "authorId",
  "ownerId",
  "hostId",
  "reporterId",
  "senderId",
  "recipientId",
  "viewerId",
  "followerId",
  "followingId",
  "blockerId",
  "blockedId",
  "muterId",
  "mutedId",
  "actorId",
  "fromId",
  "toId",
  "updatedBy",
  "subjectUserId",
  "reviewerId",
  "decidedById",
  "suspendedBy",
  "takenDownBy",
  "adminId",
  "reviewedBy",
  "userOpenId",
  "openId",
]);

const allTables: AnyPgTable[] = [
  core,
  activity,
  live,
  graduation,
  mediaBudget,
  memberFeatures,
  moderation,
  receipts,
  safety,
  sessions,
  stories,
].flatMap((module) =>
  Object.values(module).filter((value): value is AnyPgTable =>
    is(value, PgTable),
  ),
);

const userLinked = allTables.filter((table) =>
  getTableConfig(table).columns.some((c) => USER_COLUMNS.has(c.name)),
);

const covered = new Set(EXPORT_SECTIONS.flatMap((s) => [...s.covers]));

describe("data export covers every table that holds personal data", () => {
  it("scans the whole schema", () => {
    expect(allTables.length).toBeGreaterThan(30);
    expect(userLinked.length).toBeGreaterThan(25);
  });

  it("has every user-linked table either exported or explicitly excluded with a reason", () => {
    const missing = userLinked
      .map(tableId)
      .filter((id) => !covered.has(id) && !(id in EXCLUDED_TABLES));
    expect(
      missing,
      `These tables have a user column but are neither exported nor excluded: ${missing.join(", ")}. ` +
        "Add a section to server/account-data-registry.ts, or add the table to EXCLUDED_TABLES with a reason.",
    ).toEqual([]);
  });

  it("never lists a table as both exported and excluded, and every reason is a real sentence", () => {
    for (const [id, reason] of Object.entries(EXCLUDED_TABLES)) {
      expect(covered.has(id), `${id} is both exported and excluded`).toBe(
        false,
      );
      expect(reason.length).toBeGreaterThan(25);
    }
  });

  it("only names tables that exist, so a rename cannot leave a stale entry", () => {
    const known = new Set(allTables.map(tableId));
    for (const id of [...covered, ...Object.keys(EXCLUDED_TABLES)]) {
      expect(known.has(id), `${id} is not a table in the Drizzle schema`).toBe(
        true,
      );
    }
  });

  it("uses unique section keys, including the previously missing data", () => {
    const keys = EXPORT_SECTIONS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const required of [
      "hostedStreams",
      "appeals",
      "activityInbox",
      "pushDevices",
      "publishReceipts",
    ]) {
      expect(keys).toContain(required);
    }
  });

  it("uses the receipt operation ID as a legacy-safe string pagination cursor", async () => {
    const receiptsSection = EXPORT_SECTIONS.find(
      (section) => section.key === "publishReceipts",
    );
    expect(receiptsSection?.cursorType).toBe("string");
    expect(receiptsSection).toBeDefined();

    let selectedColumns: Record<string, unknown> | undefined;
    let orderedBy: unknown;
    const tx = {
      select(columns: Record<string, unknown>) {
        selectedColumns = columns;
        return {
          from() {
            return {
              where() {
                return {
                  orderBy(column: unknown) {
                    orderedBy = column;
                    return {
                      async limit() {
                        return [
                          { operationId: "publish-a", postId: null },
                          { operationId: "publish-b", postId: null },
                        ];
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    };

    const page = await receiptsSection!.load(tx as never, 7, {
      afterId: "publish-before",
      limit: 1,
    });
    expect(page.nextAfterId).toBe("publish-a");
    expect(orderedBy).toBeDefined();
    expect(selectedColumns).not.toHaveProperty("id");
    expect(selectedColumns).toHaveProperty("operationId");
  });
});

describe("collectFullExport follows every continuation cursor", () => {
  it("merges later pages into the first page and drops the paging metadata", async () => {
    const calls: unknown[] = [];
    const data = await collectFullExport(
      {
        posts: [{ id: 1 }, { id: 2 }],
        comments: [{ id: 9 }],
        pagination: { pageSize: 2, truncated: { posts: 2 } },
      },
      async (input) => {
        calls.push(input);
        return input.afterId === 2
          ? { rows: [{ id: 3 }, { id: 4 }], nextAfterId: 4 }
          : { rows: [{ id: 5 }], nextAfterId: null };
      },
    );
    expect(calls).toEqual([
      { section: "posts", afterId: 2 },
      { section: "posts", afterId: 4 },
    ]);
    expect(data.posts).toEqual([1, 2, 3, 4, 5].map((id) => ({ id })));
    expect(data.comments).toEqual([{ id: 9 }]);
    expect(data).not.toHaveProperty("pagination");
    expect(data).not.toHaveProperty("incompleteSections");
  });

  it("reports a section it cannot finish instead of silently shortening it", async () => {
    const data = await collectFullExport(
      {
        stories: [{ id: 1 }],
        pagination: { pageSize: 1, truncated: { stories: null } },
      },
      async () => ({ rows: [], nextAfterId: null }),
    );
    expect(data.incompleteSections).toEqual(["stories"]);
  });

  it("stops after a bounded number of pages even if the server never finishes", async () => {
    let pages = 0;
    const data = await collectFullExport(
      { likes: [], pagination: { pageSize: 1, truncated: { likes: 0 } } },
      async () => {
        pages += 1;
        return { rows: [{}], nextAfterId: pages };
      },
    );
    expect(pages).toBe(MAX_EXPORT_PAGES_PER_SECTION);
    expect(data.incompleteSections).toEqual(["likes"]);
  });
});
