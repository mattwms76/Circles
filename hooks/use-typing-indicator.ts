import { useEffect, useState } from "react";

import { subscribeTyping, typingCount } from "../lib/typing-store";

/** Re-renders while someone else is composing in the conversation, then lets it lapse. */
export function useTypingCount(conversationId: number | null): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((tick) => tick + 1);
    const unsubscribe = subscribeTyping(bump);
    // Hints expire on their own; a slow tick clears the indicator without a "stopped" event.
    const timer = setInterval(bump, 2000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);
  return conversationId === null ? 0 : typingCount(conversationId);
}
