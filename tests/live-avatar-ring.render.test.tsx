import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react-test-renderer";
import { contrastRatio } from "../lib/ui-accessibility";
import { C } from "../lib/circles-theme";
import { allText, byType, flush, renderTree } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  reduceMotion: Promise.resolve(false) as Promise<boolean>,
  listeners: [] as ((enabled: boolean) => void)[],
  removed: 0,
  loops: [] as {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }[],
  timings: [] as { toValue: number; useNativeDriver: boolean }[],
  stoppedValues: 0,
}));

vi.mock("react-native", () => {
  class Value {
    constructor(public value: number) {}
    stopAnimation() {
      fixture.stoppedValues += 1;
    }
    setValue(next: number) {
      this.value = next;
    }
    interpolate(config: { outputRange: number[] }) {
      return config.outputRange;
    }
  }
  return {
    AccessibilityInfo: {
      isReduceMotionEnabled: () => fixture.reduceMotion,
      addEventListener: (_event: string, listener: (e: boolean) => void) => {
        fixture.listeners.push(listener);
        return { remove: () => (fixture.removed += 1) };
      },
    },
    Animated: {
      Value,
      View: "AnimatedView",
      timing: (
        _v: unknown,
        config: { toValue: number; useNativeDriver: boolean },
      ) => {
        fixture.timings.push(config);
        return config;
      },
      sequence: (steps: unknown[]) => steps,
      loop: () => {
        const loop = { start: vi.fn(), stop: vi.fn() };
        fixture.loops.push(loop);
        return loop;
      },
    },
    Easing: { out: () => "out", in: () => "in", quad: "quad" },
    StyleSheet: { create: <T,>(value: T) => value },
    Text: "Text",
    View: "View",
  };
});

const { LiveAvatarRing } = await import("../components/live-avatar-ring");

const ring = (props: Partial<Parameters<typeof LiveAvatarRing>[0]> = {}) =>
  createElement(LiveAvatarRing, { size: 58, live: true, ...props });

beforeEach(() => {
  fixture.reduceMotion = Promise.resolve(false);
  fixture.listeners = [];
  fixture.removed = 0;
  fixture.loops = [];
  fixture.timings = [];
  fixture.stoppedValues = 0;
});

describe("LiveAvatarRing", () => {
  it("renders nothing for a stream that is not live", async () => {
    const tree = await renderTree(ring({ live: false }));
    expect(tree.toJSON()).toBeNull();
    expect(fixture.loops).toHaveLength(0);
  });

  it("is a decorative overlay that cannot take touches or accessibility focus", async () => {
    const tree = await renderTree(ring());
    const overlay = byType(tree, "View")[0];
    expect(overlay.props).toMatchObject({
      accessible: false,
      importantForAccessibility: "no-hide-descendants",
      pointerEvents: "none",
    });
    expect(overlay.props.style).toContainEqual({
      width: 58,
      height: 58,
      borderRadius: 58,
    });
    expect(overlay.props.style[0]).toMatchObject({ position: "absolute" });
  });

  it("stays still until the system confirms reduced motion is off", async () => {
    let answer!: (enabled: boolean) => void;
    fixture.reduceMotion = new Promise((resolve) => (answer = resolve));
    await renderTree(ring());
    expect(fixture.loops).toHaveLength(0);
    await act(async () => answer(false));
    expect(fixture.loops).toHaveLength(1);
    expect(fixture.loops[0].start).toHaveBeenCalledTimes(1);
  });

  it("never animates when reduced motion is on, the query fails, or animate is false", async () => {
    fixture.reduceMotion = Promise.resolve(true);
    await renderTree(ring());
    fixture.reduceMotion = Promise.reject(new Error("unsupported"));
    await renderTree(ring());
    fixture.reduceMotion = Promise.resolve(false);
    await renderTree(ring({ animate: false }));
    expect(fixture.loops).toHaveLength(0);
  });

  it("pulses with the native driver and follows live changes to the reduce-motion setting", async () => {
    await renderTree(ring());
    expect(fixture.timings).toEqual([
      expect.objectContaining({ toValue: 1, useNativeDriver: true }),
      expect.objectContaining({ toValue: 0, useNativeDriver: true }),
    ]);
    const first = fixture.loops[0];
    await act(async () => fixture.listeners[0](true));
    expect(first.stop).toHaveBeenCalledTimes(1);
    await act(async () => fixture.listeners[0](false));
    expect(fixture.loops).toHaveLength(2);
    expect(fixture.loops[1].start).toHaveBeenCalledTimes(1);
  });

  it("stops the loop and the subscription on unmount", async () => {
    const tree = await renderTree(ring());
    await flush();
    await act(async () => tree.unmount());
    expect(fixture.loops[0].stop).toHaveBeenCalledTimes(1);
    expect(fixture.removed).toBe(1);
  });

  it("shows the LIVE label on avatars of 40 or more and only a dot on smaller ones", async () => {
    const large = await renderTree(ring({ size: 58, avatarSize: 50 }));
    expect(allText(large)).toContain("LIVE");
    const small = await renderTree(ring({ size: 36, avatarSize: 28 }));
    expect(allText(small)).not.toContain("LIVE");
  });

  it("derives the pulse size from the frame minus its story inset", async () => {
    const tree = await renderTree(ring({ size: 58, inset: 4 }));
    const pulse = byType(tree, "AnimatedView")[0];
    expect(pulse.props.style[1]).toMatchObject({ width: 50, height: 50 });
  });

  it("puts the small LIVE label on the accessible action fill rather than decorative coral", async () => {
    const tree = await renderTree(ring({ size: 58, avatarSize: 50 }));
    const label = byType(tree, "Text")[0];
    const indicator = label.parent!;
    expect(indicator.props.style).toContainEqual(
      expect.objectContaining({ backgroundColor: C.action }),
    );
    expect(label.props.style).toMatchObject({ color: C.actionText });
    expect(contrastRatio(C.actionText, C.action)).toBeGreaterThanOrEqual(4.5);
  });
});
