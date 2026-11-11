import type { Conversation } from "./social";

export const INBOX_PAGE_DEFAULT_LIMIT = 20;
export const INBOX_PAGE_MAX_LIMIT = 50;
export const INBOX_PROJECTION_CONCURRENCY = 4;

/** Full transaction snapshot freezes insertion eligibility, not current access or DTO display. */
export type InboxCursor = {
  snapshot: string;
  messageCeiling: number;
  conversationCeiling: number;
  activityId: number;
  id: number;
  scope: string;
};
export type InboxPage = {
  items: Conversation[];
  nextCursor: InboxCursor | null;
};
export type InboxPageOptions = {
  cursor?: InboxCursor;
  limit?: number;
  search?: string;
  kind?: "direct" | "circle";
};

/** Bounded PostgreSQL pg_snapshot syntax; never pass an unchecked cursor cast to SQL. */
export function isInboxSnapshot(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 8192 ||
    !/^\d{1,19}:\d{1,19}:(?:\d{1,19}(?:,\d{1,19})*)?$/.test(value)
  )
    return false;
  const [lower, upper, active] = value.split(":");
  const xmin = BigInt(lower!);
  const xmax = BigInt(upper!);
  if (xmin < 1n || xmin > xmax || xmax > 9223372036854775807n) return false;
  const ids = active ? active.split(",") : [];
  if (ids.length > 512) return false;
  let previous = xmin - 1n;
  return ids.every((id) => {
    const xid = BigInt(id);
    const valid = xid >= xmin && xid < xmax && xid > previous;
    previous = xid;
    return valid;
  });
}

/** Reserved allocator namespace. Existing owners may retain their exact current handle. */
export function isGeneratedProfileHandle(handle: string): boolean {
  return handle.trim().replace(/^@/, "").toLowerCase().startsWith("member-");
}

/** Runs no more than the supplied number of projections at once, retaining input order. */
export async function mapInboxBounded<Input, Output>(
  items: readonly Input[],
  concurrency: number,
  project: (item: Input) => Promise<Output>,
): Promise<Output[]> {
  const output = new Array<Output>(items.length);
  let next = 0;
  let failed = false;
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(items.length, concurrency) }, async () => {
      while (!failed && next < items.length) {
        const index = next++;
        try {
          output[index] = await project(items[index]);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
  return output;
}
