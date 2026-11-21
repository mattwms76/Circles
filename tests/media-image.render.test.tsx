import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react-test-renderer";
import {
  allText,
  byType,
  flush,
  press,
  renderTree,
  rerender,
} from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  os: "ios" as string,
  user: { id: 7 } as { id: number } | null,
  token: "bearer-7" as string | null,
  tokenRequests: 0,
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return fixture.os;
    },
  },
  Pressable: "Pressable",
  StyleSheet: { create: <T,>(value: T) => value },
  Text: "Text",
  View: "View",
}));
vi.mock("expo-image", () => ({ Image: "ExpoImage" }));
vi.mock("@/constants/oauth", () => ({
  getApiBaseUrl: () => "https://api.test",
  getApiRequestUrl: (path: string) => `https://api.test${path}`,
}));
vi.mock("@/lib/_core/auth", () => ({
  getSessionToken: () => {
    fixture.tokenRequests += 1;
    return Promise.resolve(fixture.token);
  },
}));
vi.mock("@/hooks/circles-context-core", () => ({
  useCircles: () => ({ user: fixture.user }),
}));

const { Image } = await import("../components/media-image");

const ENCRYPTED =
  "/manus-storage/social-encrypted/7/123e4567-e89b-42d3-a456-426614174000.jpg.enc";
const REMOTE = "https://images.example/a.png";

const image = (props: Record<string, unknown>) =>
  createElement(Image as never, props as never);

beforeEach(() => {
  fixture.os = "ios";
  fixture.user = { id: 7 };
  fixture.token = "bearer-7";
  fixture.tokenRequests = 0;
});

describe("media Image", () => {
  it("renders public remote media directly without asking for a bearer", async () => {
    const tree = await renderTree(image({ source: { uri: REMOTE } }));
    expect(byType(tree, "ExpoImage")[0].props.source).toEqual({ uri: REMOTE });
    expect(fixture.tokenRequests).toBe(0);
  });

  it("keeps protected native media idle (neutral placeholder, no request) until the bearer resolves, then authorizes it", async () => {
    let release!: (token: string) => void;
    const pending = new Promise<string | null>(
      (resolve) => (release = resolve),
    );
    fixture.token = null;
    const auth = await import("@/lib/_core/auth");
    const spy = vi
      .spyOn(auth, "getSessionToken")
      .mockImplementation(() => pending);
    const tree = await renderTree(
      image({ source: { uri: ENCRYPTED }, accessibilityLabel: "photo" }),
    );
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
    expect(byType(tree, "View")[0].props.accessibilityLabel).toBe("photo");
    await act(async () => release("bearer-7"));
    expect(byType(tree, "ExpoImage")[0].props.source).toEqual({
      uri: `https://api.test/api/media/${ENCRYPTED.slice("/manus-storage/".length)}`,
      headers: { Authorization: "Bearer bearer-7" },
    });
    spy.mockRestore();
  });

  it("stays idle with no token at all rather than sending an unauthenticated request", async () => {
    fixture.token = null;
    const tree = await renderTree(image({ source: { uri: ENCRYPTED } }));
    await flush();
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
  });

  it("uses plain URLs for protected media on web, where the browser session authorizes it", async () => {
    fixture.os = "web";
    const tree = await renderTree(image({ source: { uri: ENCRYPTED } }));
    expect(byType(tree, "ExpoImage")[0].props.source.headers).toBeUndefined();
    expect(fixture.tokenRequests).toBe(0);
  });

  it("forwards the caller's onError and then renders the supplied fallback", async () => {
    const onError = vi.fn();
    const tree = await renderTree(
      image({
        source: { uri: REMOTE },
        onError,
        fallback: createElement("Text", null, "initials"),
      }),
    );
    const event = { error: "boom" };
    await act(async () => byType(tree, "ExpoImage")[0].props.onError(event));
    expect(onError).toHaveBeenCalledWith(event);
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
    expect(allText(tree)).toBe("initials");
  });

  it("falls back even if the caller's onError throws", async () => {
    const tree = await renderTree(
      image({
        source: { uri: REMOTE },
        onError: () => {
          throw new Error("caller bug");
        },
      }),
    );
    await act(async () => {
      try {
        byType(tree, "ExpoImage")[0].props.onError({});
      } catch {
        /* the caller's error propagates after the fallback is recorded */
      }
    });
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
  });

  it("shows an unavailable state with exactly one retry that re-mounts the image", async () => {
    const onRetry = vi.fn();
    const tree = await renderTree(
      image({ source: { uri: REMOTE }, unavailableLabel: "Photo", onRetry }),
    );
    await act(async () => byType(tree, "ExpoImage")[0].props.onError({}));
    expect(allText(tree)).toContain("Photo");
    const retry = byType(tree, "Pressable")[0];
    expect(retry.props.accessibilityLabel).toBe("Retry photo");
    await press(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(byType(tree, "ExpoImage")).toHaveLength(1);
    await act(async () => byType(tree, "ExpoImage")[0].props.onError({}));
    expect(byType(tree, "Pressable")).toHaveLength(0);
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
  });

  it("does not carry a failed state from one account to another for the same source", async () => {
    const tree = await renderTree(image({ source: { uri: REMOTE } }));
    await act(async () => byType(tree, "ExpoImage")[0].props.onError({}));
    expect(byType(tree, "ExpoImage")).toHaveLength(0);
    fixture.user = { id: 8 };
    await rerender(tree, image({ source: { uri: REMOTE } }));
    expect(byType(tree, "ExpoImage")).toHaveLength(1);
  });
});
