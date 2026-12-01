import { router } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import { requireDb } from "./require-db";
import { assertPlatformFeature } from "./platform-settings";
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
  liveViewerMuteInput,
  liveScheduleInput,
  liveCancelScheduleInput,
} from "./live-schemas";
import {
  cancelScheduledStream,
  listUpcomingScheduledStreams,
  scheduleStream,
} from "./scheduled-streams";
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
  handleLiveMuteViewer,
  handleLiveRemoveChat,
  handleLiveUnmuteViewer,
  handleLiveReact,
} from "./live-handlers";

const liveEnabledProcedure = spaceProcedure.use(async ({ next }) => {
  await assertPlatformFeature(await requireDb(), "liveStreamingEnabled");
  return next();
});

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
  // handleLiveList validates viewer scope before requiring the database, then
  // enforces the same feature gate before issuing its query.
  list: spaceProcedure
    .input(liveListInput)
    .query(({ ctx, input }) => handleLiveList(ctx, input)),

  create: spaceProcedure
    .input(liveCreateInput)
    .mutation(({ ctx, input }) => handleLiveCreate(ctx, input)),

  end: spaceProcedure
    .input(liveEndInput)
    .mutation(({ ctx, input }) => handleLiveEnd(ctx, input)),

  heartbeat: liveEnabledProcedure
    .input(liveHeartbeatInput)
    .mutation(({ ctx, input }) => handleLiveHeartbeat(ctx, input)),

  join: liveEnabledProcedure
    .input(liveJoinInput)
    .mutation(({ ctx, input }) => handleLiveJoin(ctx, input)),

  relay: liveEnabledProcedure
    .input(liveRelayInput)
    .query(({ ctx, input }) => handleLiveRelay(ctx, input)),

  peerAuthority: liveEnabledProcedure
    .input(livePeerAuthorityInput)
    .query(({ ctx, input }) => handleLivePeerAuthority(ctx, input)),

  leave: spaceProcedure
    .input(liveLeaveInput)
    .mutation(({ ctx, input }) => handleLiveLeave(ctx, input)),

  signals: liveEnabledProcedure
    .input(liveSignalsInput)
    .query(({ ctx, input }) => handleLiveSignals(ctx, input)),

  signal: liveEnabledProcedure
    .input(liveSignalInput)
    .mutation(({ ctx, input }) => handleLiveSignal(ctx, input)),

  chat: liveEnabledProcedure
    .input(liveChatInput)
    .query(({ ctx, input }) => handleLiveChat(ctx, input)),

  sendChat: liveEnabledProcedure
    .input(liveSendChatInput)
    .mutation(({ ctx, input }) => handleLiveSendChat(ctx, input)),

  /**
   * Host or circle moderator removes one chat line from their own broadcast. Like end/leave this
   * is wind-down moderation, so it stays available when live streaming is switched off.
   */
  removeChat: spaceProcedure
    .input(liveRemoveChatInput)
    .mutation(({ ctx, input }) => handleLiveRemoveChat(ctx, input)),

  /** Host-only: stop one viewer sending chat on this stream. */
  muteViewer: liveEnabledProcedure
    .input(liveViewerMuteInput)
    .mutation(({ ctx, input }) => handleLiveMuteViewer(ctx, input)),

  /** Host-only: lift a viewer's chat mute on this stream. */
  unmuteViewer: liveEnabledProcedure
    .input(liveViewerMuteInput)
    .mutation(({ ctx, input }) => handleLiveUnmuteViewer(ctx, input)),

  /** Host schedules a stream; a reminder push goes to the host 15 minutes before it starts. */
  scheduleStream: liveEnabledProcedure
    .input(liveScheduleInput)
    .mutation(({ ctx, input }) => scheduleStream(ctx.user.id, input)),

  /** Host cancels one of their own upcoming schedules. */
  cancelScheduledStream: liveEnabledProcedure
    .input(liveCancelScheduleInput)
    .mutation(({ ctx, input }) => cancelScheduledStream(ctx.user.id, input.id)),

  /** The host's own upcoming schedules, soonest first. */
  upcomingScheduledStreams: liveEnabledProcedure.query(({ ctx }) =>
    listUpcomingScheduledStreams(ctx.user.id),
  ),

  react: liveEnabledProcedure
    .input(liveReactInput)
    .mutation(({ ctx, input }) => handleLiveReact(ctx, input)),
});
