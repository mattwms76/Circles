import type { AuthGateState } from "@/lib/feed-ui-helpers";
import { trpc } from "@/lib/trpc";

import {
  INBOX_PAGE_DEFAULT_LIMIT,
  type InboxCursor,
} from "../../shared/inbox-pagination";

export function useMessagesScreenData({
  user,
  search,
  filter,
  cursor,
  authState,
}: {
  user: { id: number; name: string | null } | null;
  search: string;
  filter: string;
  cursor: InboxCursor | undefined;
  authState: AuthGateState;
}) {
  const conversations = trpc.social.conversationsPage.useQuery(
    {
      viewerScope: user?.id,
      search: search.trim().slice(0, 120),
      kind:
        filter === "Circles"
          ? "circle"
          : filter === "Direct"
            ? "direct"
            : undefined,
      limit: INBOX_PAGE_DEFAULT_LIMIT,
      cursor,
    },
    {
      enabled: authState === "authenticated" && !!user,
      // Older pages retain their immutable boundary; only the newest visible page is live.
      refetchInterval: cursor ? false : 3000,
    },
  );
  return { conversations };
}
