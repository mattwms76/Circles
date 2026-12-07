import { useEffect, useState } from "react";

import {
  listOfflineDrafts,
  subscribeOfflineDrafts,
} from "../lib/offline-draft-outbox";

/** How many posts and comments this person has saved to send once they are back online. */
export function usePendingOfflineDrafts(userId: number | undefined): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId) {
      setCount(0);
      return;
    }
    const read = () =>
      setCount(
        listOfflineDrafts(userId).filter((draft) => draft.kind !== "message")
          .length,
      );
    read();
    return subscribeOfflineDrafts(read);
  }, [userId]);
  return count;
}
