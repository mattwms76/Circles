import {
  batch1OperationIdentityMatches,
  batch1OperationKey,
  type Batch1OperationIdentity,
  type Batch1OperationScope,
} from "./batch1-mutation-feedback";

export type StoryPublishStage = "uploading" | "publishing" | null;
export type StoryPublishLifecycle = {
  pendingScope: Batch1OperationScope | null;
  stage: StoryPublishStage;
  // Unlike focus-only feedback, preparation stays fenced until its own finally.
  // Once submitted, the immutable attempt is safe to reconcile from a new focus.
  preparingScope: Batch1OperationScope | null;
};
export type StoryPublishLifecycleEvent =
  | { type: "start"; scope: Batch1OperationScope; fencePreparation: boolean }
  | { type: "stage"; scope: Batch1OperationScope; stage: StoryPublishStage }
  | { type: "submitted"; scope: Batch1OperationScope }
  | { type: "blur" | "settle"; scope: Batch1OperationScope };

export function createStoryPublishLifecycle(): StoryPublishLifecycle {
  return { pendingScope: null, stage: null, preparingScope: null };
}

function ownsScope(
  current: Batch1OperationScope | null,
  scope: Batch1OperationScope,
): boolean {
  return !!current && batch1OperationKey(current) === batch1OperationKey(scope);
}

/** Only an operation's own activation can clear its transient feedback/fence. */
export function reduceStoryPublishLifecycle(
  state: StoryPublishLifecycle,
  event: StoryPublishLifecycleEvent,
): StoryPublishLifecycle {
  if (event.type === "start") {
    return {
      pendingScope: event.scope,
      stage: null,
      preparingScope: event.fencePreparation
        ? event.scope
        : state.preparingScope,
    };
  }
  if (event.type === "stage") {
    return ownsScope(state.pendingScope, event.scope)
      ? { ...state, stage: event.stage }
      : state;
  }
  if (event.type === "submitted") {
    return {
      ...state,
      preparingScope: ownsScope(state.preparingScope, event.scope)
        ? null
        : state.preparingScope,
      stage: ownsScope(state.pendingScope, event.scope)
        ? "publishing"
        : state.stage,
    };
  }
  const ownsPending = ownsScope(state.pendingScope, event.scope);
  return {
    pendingScope: ownsPending ? null : state.pendingScope,
    stage: ownsPending ? null : state.stage,
    preparingScope:
      event.type === "settle" && ownsScope(state.preparingScope, event.scope)
        ? null
        : state.preparingScope,
  };
}

export function storyPublishLifecycleIsBusy(
  state: StoryPublishLifecycle,
  identity: Batch1OperationIdentity,
): boolean {
  return [state.pendingScope, state.preparingScope].some(
    (scope) => !!scope && batch1OperationIdentityMatches(scope, identity),
  );
}

/** New-focus presses cannot duplicate preparation; submitted retries are immutable. */
export function storyPublishPreparationIsFenced({
  isStory,
  hasUnsettledAttempt,
  hasActiveOperation,
}: {
  isStory: boolean;
  hasUnsettledAttempt: boolean;
  hasActiveOperation: boolean;
}): boolean {
  return isStory && !hasUnsettledAttempt && hasActiveOperation;
}
