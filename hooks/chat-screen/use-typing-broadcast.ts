import { useEffect, useRef } from "react";

const TYPING_SEND_INTERVAL_MS = 3000;

/** Tells the other participants you are composing, at most once every few seconds. */
export function useTypingBroadcast({
  conversationId,
  text,
  enabled,
  send,
}: {
  conversationId: number;
  text: string;
  enabled: boolean;
  send: (conversationId: number) => Promise<unknown>;
}) {
  const lastSentAt = useRef(0);
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);
  useEffect(() => {
    if (!enabled || !text.trim()) return;
    const now = Date.now();
    if (now - lastSentAt.current < TYPING_SEND_INTERVAL_MS) return;
    lastSentAt.current = now;
    // A missed hint costs nothing: typing is advisory and never retried.
    void Promise.resolve(sendRef.current(conversationId)).catch(
      () => undefined,
    );
  }, [conversationId, enabled, text]);
}
