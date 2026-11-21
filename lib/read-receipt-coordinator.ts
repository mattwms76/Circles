import { isExplicitChatEditorAuthorityError } from "./parity27-chat-editor-state";
import { readReceiptRetryDelayMs } from "./message-composition";

/**
 * Coordinates "Seen" acknowledgements for a chat transcript.
 *
 * The screen effect calls `sync` whenever the newest delivered message changes
 * (or the conversation/authority scope changes) and `dispose` on cleanup. The
 * coordinator owns the acknowledgement state so the mid-flight race is testable:
 * when a newer message is delivered while a mark-read request is still awaiting
 * its response, the effect will not re-run again after the response settles, so
 * the settled request hands the follow-up to the newest run's loop ("kick").
 */
export type ReadReceiptMarkRead = (input: {
  conversationId: number;
  throughMessageId: number;
}) => Promise<unknown>;

type AcknowledgeCall = {
  scope: string;
  conversationId: number;
  markRead: ReadReceiptMarkRead;
  onAuthorityLoss: () => void;
};

type CoordinatorState = {
  scope: string;
  acknowledgedThrough: number;
  targetMessageId: number;
  failedAttempts: number;
  inFlight: boolean;
  /** Set when a target advance was observed while a request was in flight. */
  kick: boolean;
};

function freshState(scope: string, targetMessageId: number): CoordinatorState {
  return {
    scope,
    acknowledgedThrough: 0,
    targetMessageId,
    failedAttempts: 0,
    inFlight: false,
    kick: false,
  };
}

export function createReadReceiptCoordinator(deps: {
  /** Schedules a bounded retry; the caller owns the timer and its cleanup. */
  scheduleRetry: (run: () => void, delayMs: number) => void;
}) {
  let state: CoordinatorState = freshState("", 0);
  let disposed = false;
  let latestCall: AcknowledgeCall | null = null;

  const acknowledgeLatest = async (call: AcknowledgeCall) => {
    latestCall = call;
    if (
      disposed ||
      state.scope !== call.scope ||
      state.inFlight ||
      state.acknowledgedThrough >= state.targetMessageId
    ) {
      // A message delivered while another acknowledgement is still awaiting its
      // response advanced the target. The effect will not re-run for it again,
      // so remember to pick it up when the in-flight request settles.
      if (
        !disposed &&
        state.scope === call.scope &&
        state.inFlight &&
        state.acknowledgedThrough < state.targetMessageId
      ) {
        state.kick = true;
      }
      return;
    }
    const throughMessageId = state.targetMessageId;
    state.inFlight = true;
    try {
      await call.markRead({
        conversationId: call.conversationId,
        throughMessageId,
      });
      if (state.scope !== call.scope) return;
      state.acknowledgedThrough = Math.max(
        state.acknowledgedThrough,
        throughMessageId,
      );
      state.failedAttempts = 0;
    } catch (error) {
      if (isExplicitChatEditorAuthorityError(error)) {
        call.onAuthorityLoss();
        return;
      }
      if (
        state.scope !== call.scope ||
        state.targetMessageId !== throughMessageId
      )
        return;
      state.failedAttempts += 1;
      const retryDelay = readReceiptRetryDelayMs(state.failedAttempts);
      if (retryDelay !== null && !disposed) {
        deps.scheduleRetry(() => {
          void acknowledgeLatest(call);
        }, retryDelay);
      }
      return;
    } finally {
      if (state.scope === call.scope) {
        state.inFlight = false;
        // A target that advanced while this request was in flight was recorded
        // as a kick by the newest effect run. Run the newest call's loop; this
        // run's closure may already be superseded.
        if (
          state.kick &&
          latestCall &&
          state.acknowledgedThrough < state.targetMessageId
        ) {
          state.kick = false;
          void acknowledgeLatest(latestCall);
        }
      }
    }
  };

  return {
    sync(
      scope: string,
      newestDeliveredMessageId: number,
      call: {
        conversationId: number;
        markRead: ReadReceiptMarkRead;
        onAuthorityLoss: () => void;
      },
    ) {
      // A sync call always comes from a live effect body, so it re-activates
      // the coordinator after the previous run's cleanup.
      disposed = false;
      if (state.scope !== scope) {
        state = freshState(scope, newestDeliveredMessageId);
      } else if (newestDeliveredMessageId > state.targetMessageId) {
        // A new delivered message is a new acknowledgement target. Do not let a
        // previous terminal failure suppress its bounded retry budget.
        state.targetMessageId = newestDeliveredMessageId;
        state.failedAttempts = 0;
      }
      if (state.acknowledgedThrough >= state.targetMessageId) return;
      void acknowledgeLatest({ scope, ...call });
    },
    /** Mirrors the screen's authority-lock reset: forget the conversation. */
    reset() {
      state = freshState("", 0);
    },
    dispose() {
      disposed = true;
    },
    /** Test visibility into the acknowledgement bookkeeping. */
    snapshot() {
      return state;
    },
  };
}
