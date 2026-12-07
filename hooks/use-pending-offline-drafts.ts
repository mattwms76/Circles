import { useCallback, useSyncExternalStore } from "react";

import {
  listOfflineDrafts,
  subscribeOfflineDrafts,
} from "../lib/offline-draft-outbox";

/** How many posts and comments this person has saved to send once they are back online. */
export function usePendingOfflineDrafts(userId: number | undefined): number {
  const getSnapshot = useCallback(
    () =>
      userId
        ? listOfflineDrafts(userId).filter((draft) => draft.kind !== "message")
            .length
        : 0,
    [userId],
  );
  return useSyncExternalStore(subscribeOfflineDrafts, getSnapshot, () => 0);
}
