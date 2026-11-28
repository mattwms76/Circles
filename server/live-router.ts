import { router } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import {
  liveListInput,
  liveCreateInput,
  liveEndInput,
  liveHeartbeatInput,
  liveJoinInput,
  liveRelayInput,
  livePeerAuthorityInput,
  liveLeaveInput,
  liveSignalsInput,
  liveSignalInput,
  liveChatInput,
  liveSendChatInput,
  liveReactInput,
  liveRemoveChatInput,
} from "./live-schemas";
import {
  handleLiveList,
  handleLiveCreate,
  handleLiveEnd,
  handleLiveHeartbeat,
  handleLiveJoin,
  handleLiveRelay,
  handleLivePeerAuthority,
  handleLiveLeave,
  handleLiveSignals,
  handleLiveSignal,
  handleLiveChat,
  handleLiveSendChat,
  handleLiveRemoveChat,
  handleLiveReact,
} from "./live-handlers";

// Tests and callers have always imported the live limits and pure helpers from here.
export * from "./live-limits";
export {
  canHostCircleRole,
  canSendSignal,
  hasActiveHostLease,
  hasActiveLease,
  hasActiveViewerLease,
  hasCurrentLiveSignalGeneration,
  hostLeaseBelongsToStream,
  isLiveSignalVisibleToSession,
  isP2pAudienceAtCapacity,
  signalPayloadIsValid,
  wouldExceedLiveSignalQuota,
  type LiveSignalSession,
} from "./live-service";

/**
 * Live streaming procedures. Each one validates its input here and delegates to
 * `live-service.ts`, as `social-router.ts` does for the social code.
 */
export const liveRouter = router({
  list: spaceProcedure
    .input(liveListInput)
    .query(({ ctx, input }) => handleLiveList(ctx, input)),

  create: spaceProcedure
    .input(liveCreateInput)
    .mutation(({ ctx, input }) => handleLiveCreate(ctx, input)),

  end: spaceProcedure
    .input(liveEndInput)
    .mutation(({ ctx, input }) => handleLiveEnd(ctx, input)),

  heartbeat: spaceProcedure
    .input(liveHeartbeatInput)
    .mutation(({ ctx, input }) => handleLiveHeartbeat(ctx, input)),

  join: spaceProcedure
    .input(liveJoinInput)
    .mutation(({ ctx, input }) => handleLiveJoin(ctx, input)),

  relay: spaceProcedure
    .input(liveRelayInput)
    .query(({ ctx, input }) => handleLiveRelay(ctx, input)),

  peerAuthority: spaceProcedure
    .input(livePeerAuthorityInput)
    .query(({ ctx, input }) => handleLivePeerAuthority(ctx, input)),

  leave: spaceProcedure
    .input(liveLeaveInput)
    .mutation(({ ctx, input }) => handleLiveLeave(ctx, input)),

  signals: spaceProcedure
    .input(liveSignalsInput)
    .query(({ ctx, input }) => handleLiveSignals(ctx, input)),

  signal: spaceProcedure
    .input(liveSignalInput)
    .mutation(({ ctx, input }) => handleLiveSignal(ctx, input)),

  chat: spaceProcedure
    .input(liveChatInput)
    .query(({ ctx, input }) => handleLiveChat(ctx, input)),

  sendChat: spaceProcedure
    .input(liveSendChatInput)
    .mutation(({ ctx, input }) => handleLiveSendChat(ctx, input)),

  /** Host or circle moderator removes one chat line from their own broadcast. */
  removeChat: spaceProcedure
    .input(liveRemoveChatInput)
    .mutation(({ ctx, input }) => handleLiveRemoveChat(ctx, input)),

  react: spaceProcedure
    .input(liveReactInput)
    .mutation(({ ctx, input }) => handleLiveReact(ctx, input)),
});
