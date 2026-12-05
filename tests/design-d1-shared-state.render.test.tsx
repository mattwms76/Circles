import React from "react";
import { byType } from "./helpers/render-tree";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import { buttonVisualTokens, contrastRatio } from "../lib/ui-accessibility";

const flatten = (value: unknown): Record<string, unknown> =>
  Array.isArray(value)
    ? Object.assign({}, ...value.map(flatten))
    : value && typeof value === "object"
      ? { ...value }
      : {};
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  Pressable: "Pressable",
  Text: "Text",
  TextInput: "TextInput",
  View: "View",
  Platform: { OS: "web" },
  StyleSheet: {
    create: (value: unknown) => value,
    flatten: (value: unknown) => flatten(value),
  },
}));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("react-native-svg", () => ({ default: "Svg", Circle: "SvgCircle" }));
vi.mock("../components/media-image", () => ({ Image: "Image" }));
vi.mock("../components/live-avatar-ring", () => ({
  LiveAvatarRing: "LiveAvatarRing",
}));
const { Button, IconButton, Input, C } =
  await import("../components/circles-ui");
let tree: ReactTestRenderer | null = null;
async function mount(node: React.ReactElement) {
  await act(async () => {
    tree = create(node);
  });
  return tree!;
}
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
});

// Host fixtures exercise the actual shared control functions, not native layout/accessibility APIs.
describe("D1 shared-state host gallery and computed adjacent contrast", () => {
  it.each([false, true])(
    "distinguishes all four Button states (secondary=%s) with readable foregrounds",
    (secondary) => {
      const states = [
        {},
        { pressed: true },
        { disabled: true },
        { loading: true },
      ].map((state) =>
        buttonVisualTokens({
          secondary,
          disabled: false,
          loading: false,
          pressed: false,
          ...state,
        }),
      );
      expect(new Set(states.map((state) => JSON.stringify(state))).size).toBe(
        4,
      );
      for (const state of states)
        expect(
          contrastRatio(state.foregroundColor, state.backgroundColor),
        ).toBeGreaterThanOrEqual(4.5);
      expect(
        buttonVisualTokens({
          secondary,
          disabled: true,
          loading: true,
          pressed: true,
        }),
      ).toEqual(states[3]);
    },
  );
  it("measures functional boundaries and error/focus text against actual shared adjacent fills, without changing dividers", () => {
    for (const fill of [C.bg, C.paper, C.sage, C.soft]) {
      expect(contrastRatio(C.controlBorder, fill)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(C.action, fill)).toBeGreaterThanOrEqual(4.5);
    }
    expect(C.border).toBe("#E8E9E2");
    expect(CIRCLES_PALETTES.dark).toEqual(CIRCLES_PALETTES.light);
    expect(C.coral).toBe("#ED604A");
  });
  it.each(["", "A populated entry"])(
    "composes focus/blur handlers and exposes distinct focus for input %j",
    async (value) => {
      const onFocus = vi.fn(),
        onBlur = vi.fn();
      const view = await mount(
        <Input
          label="Birthdate"
          value={value}
          onChangeText={vi.fn()}
          onFocus={onFocus}
          onBlur={onBlur}
        />,
      );
      const input = () => byType(view, "TextInput")[0];
      expect(flatten(input().props.style)).toMatchObject({
        borderColor: C.controlBorder,
        borderWidth: 1,
        outlineWidth: 0,
      });
      await act(async () => input().props.onFocus({}));
      expect(flatten(input().props.style)).toMatchObject({
        borderColor: C.action,
        borderWidth: 2,
        outlineWidth: 2,
      });
      expect(onFocus).toHaveBeenCalledOnce();
      await act(async () => input().props.onBlur({}));
      expect(flatten(input().props.style).borderColor).toBe(C.controlBorder);
      expect(onBlur).toHaveBeenCalledOnce();
    },
  );
  it.each(["disabled", "loading"] as const)(
    "blocks Button and IconButton handler activation when %s",
    async (state) => {
      const onPress = vi.fn();
      const view = await mount(
        <>
          <Button title="Save entry" onPress={onPress} {...{ [state]: true }} />
          <IconButton
            icon="add"
            label="Create"
            onPress={onPress}
            {...{ [state]: true }}
          />
        </>,
      );
      const buttons = byType(view, "Pressable");
      expect(buttons).toHaveLength(2);
      for (const button of buttons) {
        expect(button.props.disabled).toBe(true);
        expect(button.props["aria-disabled"]).toBe(true);
        expect(button.props["aria-busy"]).toBe(state === "loading");
        await act(async () => button.props.onPress());
      }
      expect(onPress).not.toHaveBeenCalled();
      expect(buttons[0].props.accessibilityLabel).toBe("Save entry");
      if (state === "loading") {
        expect(byType(view, "ActivityIndicator")).toHaveLength(2);
        expect(
          byType(view, "Text").some(
            (text) => text.props.children === "Save entry",
          ),
        ).toBe(true);
      }
    },
  );
  it("keeps state treatments authoritative after caller styles and gives keyboard focus to Button", async () => {
    const view = await mount(
      <Button
        title="Save"
        onPress={vi.fn()}
        style={{ backgroundColor: "transparent", borderWidth: 0 }}
      />,
    );
    const button = () => byType(view, "Pressable")[0];
    expect(
      flatten(button().props.style({ pressed: false })).backgroundColor,
    ).toBe(C.action);
    expect(
      flatten(button().props.style({ pressed: true })).backgroundColor,
    ).toBe(C.actionPressed);
    await act(async () => button().props.onFocus());
    expect(flatten(button().props.style({ pressed: false })).outlineWidth).toBe(
      2,
    );
  });
  it("gives icon-only resting, pressed, disabled and loading visibly different treatments without opacity merging", async () => {
    const view = await mount(
      <IconButton icon="add" label="Create" onPress={vi.fn()} />,
    );
    const style = (pressed: boolean) =>
      flatten(byType(view, "Pressable")[0].props.style({ pressed }));
    const resting = style(false),
      pressed = style(true);
    await act(async () =>
      view.update(
        <IconButton icon="add" label="Create" onPress={vi.fn()} disabled />,
      ),
    );
    const disabled = style(false);
    await act(async () =>
      view.update(
        <IconButton icon="add" label="Create" onPress={vi.fn()} loading />,
      ),
    );
    const loading = style(false);
    expect(
      new Set(
        [resting, pressed, disabled, loading].map((state) =>
          JSON.stringify(state),
        ),
      ).size,
    ).toBe(4);
    expect(loading.backgroundColor).toBe(C.soft);
    expect(loading.opacity).toBeUndefined();
  });
});
