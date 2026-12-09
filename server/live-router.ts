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
  liveCohostUserInput,
  liveRemoveChatInput,
  liveViewerMuteInput,
  liveScheduleInput,
  liveCancelScheduleInput,
} from "./live-schemas";
import {
  cancelScheduledStream,
  listCircleScheduledStreams,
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
  handleLiveHearts,
  handleLiveSendChat,
  handleLiveMuteViewer,
  handleLiveRemoveChat,
  handleLiveUnmuteViewer,
  handleLiveReact,
} from "./live-handlers";
import {
  handleLiveAcceptCohost,
  handleLiveCancelCohost,
  handleLiveCohostCandidates,
  handleLiveCohosts,
  handleLiveDeclineCohost,
  handleLiveInviteCohost,
  handleLiveLeaveCohost,
  handleLiveMutedViewers,
  handleLiveRemoveCohost,
} from "./live-cohosts";
import {
  noteLiveHeartbeat,
  notifyLiveChat,
  notifyLiveChatRemoved,
  notifyLiveReaction,
  notifyLiveStreamEnded,
  notifyLiveViewersChanged,
} from "./live-realtime";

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
  hasActiveViewerLease,
  hasCurrentLiveSignalGeneration,
  hostLeaseBelongsToStream,
  isLiveSignalVisibleToSession,
  isP2pAudienceAtCapacity,
  signalPayloadIsValid,
  wouldExceedLiveSignalQuota,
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

  end: spaceProcedure.input(liveEndInput).mutation(async ({ ctx, input }) => {
    const result = await handleLiveEnd(ctx, input);
    // Realtime hints run only after the authoritative write committed.
    notifyLiveStreamEnded(input.streamId);
    return result;
  }),

  heartbeat: liveEnabledProcedure
    .input(liveHeartbeatInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveHeartbeat(ctx, input);
      void noteLiveHeartbeat(input.streamId, input.ready);
      return result;
    }),

  join: liveEnabledProcedure
    .input(liveJoinInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveJoin(ctx, input);
      // A host reload is not an audience change; a viewer join is.
      if (result.hostId !== ctx.user.id)
        notifyLiveViewersChanged(input.streamId);
      return result;
    }),

  relay: liveEnabledProcedure
    .input(liveRelayInput)
    .query(({ ctx, input }) => handleLiveRelay(ctx, input)),

  peerAuthority: liveEnabledProcedure
    .input(livePeerAuthorityInput)
    .query(({ ctx, input }) => handleLivePeerAuthority(ctx, input)),

  leave: spaceProcedure
    .input(liveLeaveInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveLeave(ctx, input);
      notifyLiveViewersChanged(input.streamId);
      return result;
    }),

  signals: liveEnabledProcedure
    .input(liveSignalsInput)
    .query(({ ctx, input }) => handleLiveSignals(ctx, input)),

  signal: liveEnabledProcedure
    .input(liveSignalInput)
    .mutation(({ ctx, input }) => handleLiveSignal(ctx, input)),

  chat: liveEnabledProcedure
    .input(liveChatInput)
    .query(({ ctx, input }) => handleLiveChat(ctx, input)),

  hearts: liveEnabledProcedure
    .input(liveChatInput)
    .query(({ ctx, input }) => handleLiveHearts(ctx, input)),

  sendChat: liveEnabledProcedure
    .input(liveSendChatInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveSendChat(ctx, input);
      notifyLiveChat(input.streamId, ctx.user.id);
      return result;
    }),

  /**
   * Host or circle moderator removes one chat line from their own broadcast. Like end/leave this
   * is wind-down moderation, so it stays available when live streaming is switched off.
   */
  removeChat: spaceProcedure
    .input(liveRemoveChatInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveRemoveChat(ctx, input);
      notifyLiveChatRemoved(input.streamId);
      return result;
    }),

  /** Primary host, active co-hosts, and people who already left the stage. */
  cohosts: spaceProcedure
    .input(liveJoinInput)
    .query(({ ctx, input }) => handleLiveCohosts(ctx, input)),

  /** Circle members the primary host can invite. Empty unless they are the host. */
  cohostCandidates: liveEnabledProcedure
    .input(liveJoinInput)
    .query(({ ctx, input }) => handleLiveCohostCandidates(ctx, input)),

  /** People muted on this stream. Only an active publisher receives the list. */
  mutedViewers: spaceProcedure
    .input(liveJoinInput)
    .query(({ ctx, input }) => handleLiveMutedViewers(ctx, input)),

  /** Primary host invites one approved circle member onto the stage. */
  inviteCohost: liveEnabledProcedure
    .input(liveCohostUserInput)
    .mutation(({ ctx, input }) => handleLiveInviteCohost(ctx, input)),

  /** Primary host withdraws an open invite or seat. */
  cancelCohost: spaceProcedure
    .input(liveCohostUserInput)
    .mutation(({ ctx, input }) => handleLiveCancelCohost(ctx, input)),

  /** Invited member takes a co-host seat. Peer-to-peer rooms refuse this. */
  acceptCohost: liveEnabledProcedure
    .input(liveJoinInput)
    .mutation(({ ctx, input }) => handleLiveAcceptCohost(ctx, input)),

  /** Invited member declines. */
  declineCohost: spaceProcedure
    .input(liveJoinInput)
    .mutation(({ ctx, input }) => handleLiveDeclineCohost(ctx, input)),

  /** Co-host leaves the stage. The broadcast continues. */
  leaveCohost: spaceProcedure
    .input(liveJoinInput)
    .mutation(({ ctx, input }) => handleLiveLeaveCohost(ctx, input)),

  /** Primary host removes one co-host. The broadcast continues. */
  removeCohost: spaceProcedure
    .input(liveCohostUserInput)
    .mutation(({ ctx, input }) => handleLiveRemoveCohost(ctx, input)),

  /** Host or co-host: stop one viewer sending chat on this stream. */
  muteViewer: liveEnabledProcedure
    .input(liveViewerMuteInput)
    .mutation(({ ctx, input }) => handleLiveMuteViewer(ctx, input)),

  /** Host or co-host: lift a viewer's chat mute on this stream. */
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

  /** Streams other hosts scheduled in circles the viewer belongs to. */
  circleScheduledStreams: liveEnabledProcedure.query(({ ctx }) =>
    listCircleScheduledStreams(ctx.user.id),
  ),

  react: liveEnabledProcedure
    .input(liveReactInput)
    .mutation(async ({ ctx, input }) => {
      const result = await handleLiveReact(ctx, input);
      notifyLiveReaction(input.streamId, ctx.user.id);
      return result;
    }),
});
