import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { onlineManager } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import { createTypingState } from "../../lib/typing-state";
import { createContiguousMessageReadCoordinator } from "../../lib/live-chat-realtime-apply";
import { registerActiveChatRealtimeScope } from "../../lib/chat-realtime-scope";
import { useForegroundState } from "../use-foreground-state";
import { useWriteActor } from "../use-write-actor";
import type { useChatBase } from "./use-chat-base";
import type { useChatData } from "./use-chat-data";
import type { useChatAuthority } from "./use-chat-authority";

export function useChatDelivery(
  ctx: ReturnType<typeof useChatBase> &
    ReturnType<typeof useChatData> &
    ReturnType<typeof useChatAuthority>,
) {
  const {
    conversationId,
    user,
    setText,
    messages,
    conversationMetadata,
    authorizedConversation,
    chatAuthorityLocked,
    markRead,
    lockChatAuthority,
    readReceiptCoordinator,
    receiptRetryTimer,
  } = ctx;
  const fence = useWriteActor(user?.id);
  const foreground = useForegroundState();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const { mutateAsync: produceTyping } = trpc.social.typing.useMutation();
  const producerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typing = useRef<ReturnType<typeof createTypingState> | null>(null);
  const reader = useRef<ReturnType<
    typeof createContiguousMessageReadCoordinator
  > | null>(null);
  const [typingCount, setTypingCount] = useState(0);
  const authority =
    !!user &&
    !!authorizedConversation &&
    !chatAuthorityLocked &&
    messages.isFetchedAfterMount &&
    !messages.isError &&
    !messages.isFetching &&
    conversationMetadata.isFetchedAfterMount &&
    !conversationMetadata.isError &&
    !conversationMetadata.isFetching;
  const visible = authority && foreground && focused && fence.admitted;
  // Contiguous delivery history survives normal background refetch/focus loss. Only the
  // current visible authorized transcript may observe/acknowledge its next window.
  useEffect(() => {
    const actor = fence.capture();
    if (!actor) return;
    let disposed = false;
    const scope = { ...actor, conversationId };
    const readState = createContiguousMessageReadCoordinator(scope, () =>
      !disposed && fence.isCurrent(actor) ? scope : null,
    );
    reader.current = readState;
    return () => {
      disposed = true;
      readState.invalidate();
      if (reader.current === readState) reader.current = null;
    };
  }, [
    user?.id,
    conversationId,
    fence.generation,
    fence.admitted,
    fence.capture,
    fence.isCurrent,
    fence,
  ]);
  useEffect(() => {
    const actor = fence.capture();
    if (!actor || !visible) return;
    let disposed = false;
    const scope = { ...actor, conversationId };
    const current = () => (!disposed && fence.isCurrent(actor) ? scope : null);
    const typingState = createTypingState(scope, current);
    const receiptCoordinator = readReceiptCoordinator.current;
    typing.current = typingState;
    const detach = registerActiveChatRealtimeScope({
      ...scope,
      isCurrent: () => current() !== null,
      onTyping: (hint) => {
        if (typingState.receive(hint))
          setTypingCount(typingState.active().length);
      },
    });
    const timer = setInterval(() => {
      if (current()) setTypingCount(typingState.active().length);
    }, 500);
    return () => {
      disposed = true;
      detach();
      clearInterval(timer);
      typingState.invalidate();
      if (producerTimer.current) {
        clearTimeout(producerTimer.current);
        producerTimer.current = null;
      }
      if (typing.current === typingState) typing.current = null;
      receiptCoordinator?.dispose();
      setTypingCount(0);
      if (receiptRetryTimer.current) {
        clearTimeout(receiptRetryTimer.current);
        receiptRetryTimer.current = null;
      }
    };
  }, [
    visible,
    conversationId,
    fence.generation,
    fence.capture,
    fence.isCurrent,
    fence,
    readReceiptCoordinator,
    receiptRetryTimer,
  ]);
  const changeChatText = useCallback(
    (value: string) => {
      setText(value);
      if (producerTimer.current) {
        clearTimeout(producerTimer.current);
        producerTimer.current = null;
      }
      if (!visible || !onlineManager.isOnline() || !value.trim()) return;
      const actor = fence.capture();
      const state = typing.current;
      if (!actor || !state) return;
      producerTimer.current = setTimeout(() => {
        producerTimer.current = null;
        if (
          !fence.isCurrent(actor) ||
          !onlineManager.isOnline() ||
          !state.shouldProduce(value)
        )
          return;
        void produceTyping({
          conversationId,
          viewerScope: actor.actorId,
        }).catch(() => undefined);
      }, 300);
    },
    [setText, visible, conversationId, fence, produceTyping],
  );
  useEffect(() => {
    if (!visible) return;
    const actor = fence.capture();
    const target = reader.current?.observe(messages.data);
    const coordinator = readReceiptCoordinator.current;
    if (!actor || !target || !coordinator) return;
    coordinator.sync(
      `${actor.actorId}:${actor.credentialGeneration}:${conversationId}`,
      target,
      {
        conversationId,
        markRead: (input) =>
          fence.isCurrent(actor)
            ? markRead({ ...input, viewerScope: actor.actorId })
            : Promise.reject(new Error("Account changed")),
        onAuthorityLoss: () => {
          if (fence.isCurrent(actor)) lockChatAuthority();
        },
      },
    );
  }, [
    visible,
    messages.data,
    messages.dataUpdatedAt,
    conversationId,
    markRead,
    lockChatAuthority,
    fence.capture,
    fence.isCurrent,
    fence,
    readReceiptCoordinator,
  ]);
  return {
    typingCount: visible ? typingCount : 0,
    chatWriteAuthority: authority,
    writeActor: fence,
    changeChatText,
  };
}
