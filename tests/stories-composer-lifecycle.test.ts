import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  createBatch1OperationGuard,
  createBatch1OperationInstance,
} from "../lib/batch1-mutation-feedback";
import {
  createStoryPublishAttemptTracker,
  shouldKeepStoryPublishAttemptUnsettled,
  unsettledStoryPublishAttemptForViewer,
} from "../lib/story-publish-attempt";
import {
  createStoryPublishLifecycle,
  reduceStoryPublishLifecycle,
  storyPublishLifecycleIsBusy,
  storyPublishPreparationIsFenced,
} from "../lib/story-publish-lifecycle";

const operationId = "123e4567-e89b-42d3-a456-426614174000";
const payload = {
  viewerScope: 71,
  text: "a retained caption",
  media: `/manus-storage/social-encrypted/71/${operationId}.mp4.enc`,
  mediaType: "video" as const,
  circleId: 12,
};
function activationFixture() {
  const instance = createBatch1OperationInstance();
  const identity = instance.createIdentity(71, "composer:story:12");
  const scope = instance.activate(identity)!;
  let lifecycle = createStoryPublishLifecycle();
  lifecycle = reduceStoryPublishLifecycle(lifecycle, {
    type: "start",
    scope,
    fencePreparation: true,
  });
  return { instance, identity, scope, lifecycle };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// These exercise the production pure reducer/guard with synthetic activation
// transitions. They do not mount React or prove browser/native timing.
describe("Story composer synthetic focus lifecycle", () => {
  it("clears only submitted focus feedback on blur and exposes immutable retry after same-identity refocus", () => {
    const f = activationFixture();
    const tracker = createStoryPublishAttemptTracker();
    const attempt = tracker.prepare(payload, () => operationId);
    tracker.markSubmitted();
    let state = reduceStoryPublishLifecycle(f.lifecycle, {
      type: "submitted",
      scope: f.scope,
    });
    expect(state.stage).toBe("publishing");
    expect(state.preparingScope).toBeNull();
    f.instance.deactivate(f.scope);
    state = reduceStoryPublishLifecycle(state, {
      type: "blur",
      scope: f.scope,
    });
    const refocused = f.instance.activate(f.identity)!;
    expect(refocused.identityKey).toBe(f.scope.identityKey);
    expect(refocused.instanceId).not.toBe(f.scope.instanceId);
    expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(false);
    expect(state.stage).toBeNull();
    expect(tracker.isUnsettled()).toBe(true);
    expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBe(attempt);
    expect(attempt).toEqual({ ...payload, operationId });
    expect(Object.isFrozen(attempt)).toBe(true);
  });

  it.each(["success", "rejection"])(
    "ignores stale %s draft/cache/navigation effects while scope-safe finally releases only its own transient state",
    (outcome) => {
      const f = activationFixture();
      const tracker = createStoryPublishAttemptTracker();
      const attempt = tracker.prepare(payload, () => operationId);
      tracker.markSubmitted();
      let state = reduceStoryPublishLifecycle(f.lifecycle, {
        type: "submitted",
        scope: f.scope,
      });
      f.instance.deactivate(f.scope);
      state = reduceStoryPublishLifecycle(state, {
        type: "blur",
        scope: f.scope,
      });
      const refocused = f.instance.activate(f.identity)!;
      state = reduceStoryPublishLifecycle(state, {
        type: "start",
        scope: refocused,
        fencePreparation: false,
      });
      state = reduceStoryPublishLifecycle(state, {
        type: "submitted",
        scope: refocused,
      });
      const clearDraft = vi.fn();
      const invalidate = vi.fn();
      const navigate = vi.fn();
      const feedback = vi.fn();
      // Synthetic version of the composer's current-activation completion fence.
      if (f.instance.isCurrent(f.scope)) {
        if (outcome === "success") {
          tracker.clear();
          clearDraft();
          invalidate();
          navigate();
        } else {
          tracker.reject();
          feedback();
        }
      }
      state = reduceStoryPublishLifecycle(state, {
        type: "settle",
        scope: f.scope,
      });
      expect(clearDraft).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(feedback).not.toHaveBeenCalled();
      expect(tracker.current()).toBe(attempt);
      expect(tracker.isUnsettled()).toBe(true);
      expect(state.pendingScope).toBe(refocused);
      expect(state.stage).toBe("publishing");
      expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(true);
      state = reduceStoryPublishLifecycle(state, {
        type: "settle",
        scope: refocused,
      });
      expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(false);
    },
  );

  it("keeps a pending upload synchronously duplicate-fenced across blur/refocus until its own finally settles", async () => {
    const f = activationFixture();
    const guard = createBatch1OperationGuard();
    const tracker = createStoryPublishAttemptTracker();
    const upload = deferred();
    const submit = vi.fn();
    let state = f.lifecycle;
    const first = guard.run(f.scope, async () => {
      state = reduceStoryPublishLifecycle(state, {
        type: "stage",
        scope: f.scope,
        stage: "uploading",
      });
      try {
        await upload.promise;
        if (!f.instance.isCurrent(f.scope)) return;
        submit();
      } finally {
        state = reduceStoryPublishLifecycle(state, {
          type: "settle",
          scope: f.scope,
        });
      }
    });
    expect((await guard.run(f.scope, async () => submit())).started).toBe(
      false,
    );
    f.instance.deactivate(f.scope);
    state = reduceStoryPublishLifecycle(state, {
      type: "blur",
      scope: f.scope,
    });
    const refocused = f.instance.activate(f.identity)!;
    expect(state.pendingScope).toBeNull();
    expect(state.stage).toBeNull();
    expect(state.preparingScope).toBe(f.scope);
    expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(true);
    expect(
      storyPublishPreparationIsFenced({
        isStory: true,
        hasUnsettledAttempt: tracker.isUnsettled(),
        hasActiveOperation: guard.isActiveForAccount(refocused.accountId),
      }),
    ).toBe(true);
    upload.resolve();
    await first;
    expect(submit).not.toHaveBeenCalled();
    expect(guard.isActiveForAccount(71)).toBe(false);
    expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(false);
    expect(tracker.current()).toBeNull();
  });

  it("allows a submitted new-focus retry while the old response is pending, keeping duplicate presses fenced within that focus", async () => {
    const f = activationFixture();
    const guard = createBatch1OperationGuard();
    const tracker = createStoryPublishAttemptTracker();
    const attempt = tracker.prepare(payload, () => operationId);
    tracker.markSubmitted();
    const oldResponse = deferred();
    const retryResponse = deferred();
    const first = guard.run(f.scope, () => oldResponse.promise);
    f.instance.deactivate(f.scope);
    const refocused = f.instance.activate(f.identity)!;
    expect(
      storyPublishPreparationIsFenced({
        isStory: true,
        hasUnsettledAttempt: tracker.isUnsettled(),
        hasActiveOperation: guard.isActiveForAccount(71),
      }),
    ).toBe(false);
    const retry = vi.fn(async () => {
      expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBe(attempt);
      await retryResponse.promise;
    });
    const second = guard.run(refocused, retry);
    expect((await guard.run(refocused, retry)).started).toBe(false);
    oldResponse.resolve();
    await first;
    expect(guard.isActive(refocused)).toBe(true);
    retryResponse.resolve();
    await second;
    expect(retry).toHaveBeenCalledTimes(1);
    expect(attempt.operationId).toBe(operationId);
    expect(attempt.circleId).toBe(12);
    expect(attempt.media).toBe(payload.media);
  });

  it("unlocks definitive cap rejection without dropping the original draft or unchanged retry identity", () => {
    const f = activationFixture();
    const tracker = createStoryPublishAttemptTracker();
    const attempt = tracker.prepare(payload, () => operationId);
    tracker.markSubmitted();
    let state = reduceStoryPublishLifecycle(f.lifecycle, {
      type: "submitted",
      scope: f.scope,
    });
    const uncertain = shouldKeepStoryPublishAttemptUnsettled({
      isStory: true,
      hasUnsettledAttempt: tracker.isUnsettled(),
      storyRequestStarted: true,
      error: { data: { code: "TOO_MANY_REQUESTS" } },
    });
    if (!uncertain) tracker.reject();
    state = reduceStoryPublishLifecycle(state, {
      type: "settle",
      scope: f.scope,
    });
    expect(uncertain).toBe(false);
    expect(storyPublishLifecycleIsBusy(state, f.identity)).toBe(false);
    expect(tracker.isUnsettled()).toBe(false);
    expect(tracker.current()).toBe(attempt);
    expect(
      tracker.prepare(payload, () => {
        throw new Error("must reuse ID");
      }),
    ).toBe(attempt);
  });

  it("does not let old blur/stage/settlement alter a later activation or leak busy state into another account/resource", () => {
    const f = activationFixture();
    f.instance.deactivate(f.scope);
    const next = f.instance.activate(f.identity)!;
    let state = reduceStoryPublishLifecycle(createStoryPublishLifecycle(), {
      type: "start",
      scope: next,
      fencePreparation: true,
    });
    state = reduceStoryPublishLifecycle(state, {
      type: "stage",
      scope: next,
      stage: "uploading",
    });
    for (const type of ["blur", "settle", "submitted"] as const) {
      state = reduceStoryPublishLifecycle(state, { type, scope: f.scope });
    }
    state = reduceStoryPublishLifecycle(state, {
      type: "stage",
      scope: f.scope,
      stage: "publishing",
    });
    expect(state.pendingScope).toBe(next);
    expect(state.preparingScope).toBe(next);
    expect(state.stage).toBe("uploading");
    expect(
      storyPublishLifecycleIsBusy(
        state,
        f.instance.createIdentity(72, "composer:story:12"),
      ),
    ).toBe(false);
    expect(
      storyPublishLifecycleIsBusy(
        state,
        f.instance.createIdentity(71, "composer:story:13", 1),
      ),
    ).toBe(false);
  });
});

describe("Composer lifecycle source integration (not mounted UI)", () => {
  it("uses scope-safe blur/finally transitions but keeps stale catches and success effects fenced", () => {
    const source = readFileSync(
      new URL("../app/create.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toContain(
      'reduceStoryPublishLifecycle(current, { type: "blur", scope })',
    );
    expect(source).toContain(
      'reduceStoryPublishLifecycle(current, { type: "settle", scope })',
    );
    expect(source).toContain("storyPublishPreparationIsFenced({");
    const catchBlock = source.slice(
      source.indexOf(
        "} catch (error) {",
        source.indexOf("async function publishAfterAuth"),
      ),
      source.indexOf("function publish()"),
    );
    expect(
      catchBlock.indexOf("if (!publishScopeIsCurrent(scope)) return;"),
    ).toBeLessThan(catchBlock.indexOf("storyAttempt.reject()"));
    const successBlock = source.slice(
      source.indexOf("const result = await story.mutateAsync(attempt)"),
      source.indexOf('} else if (snapshot.mode === "post")'),
    );
    const fence = successBlock.indexOf(
      "if (!publishScopeIsCurrent(scope)) return;",
    );
    for (const effect of [
      "storyAttempt.clear()",
      "clearSelectedMedia()",
      "utils.stories.rail.invalidate",
      "router.replace",
    ]) {
      expect(fence).toBeGreaterThanOrEqual(0);
      expect(successBlock.indexOf(effect)).toBeGreaterThan(fence);
    }
  });
});
