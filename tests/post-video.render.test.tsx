import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { byType, press, renderTree } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  sources: [] as unknown[],
  players: [] as { play: ReturnType<typeof vi.fn>; loop: boolean }[],
}));

vi.mock("react-native", () => ({
  Pressable: "Pressable",
  View: "View",
}));
vi.mock("@/components/media-image", () => ({
  Image: "MediaImage",
  MediaPlaceholder: "MediaPlaceholder",
  useMediaSource: (uri: string) => ({ uri: `https://api.test/api${uri}` }),
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/circles-ui", () => ({
  C: { action: "#A53728", actionText: "#FFFFFF" },
  Icon: "Icon",
}));
vi.mock("../hooks/use-foreground-state", () => ({
  useForegroundState: () => true,
}));
vi.mock("expo-video", () => ({
  VideoView: "VideoView",
  useVideoPlayer: (
    source: unknown,
    setup: (player: { play: () => void; loop: boolean }) => void,
  ) => {
    fixture.sources.push(source);
    const player = {
      play: vi.fn(),
      loop: false,
      status: "idle",
      addListener: () => ({ remove: vi.fn() }),
    };
    setup(player);
    fixture.players.push(player);
    return player;
  },
}));

const { PostVideo } = await import("../components/post-video");

const VIDEO =
  "/media/social-encrypted/7/123e4567-e89b-42d3-a456-426614174000.mp4.enc";
const POSTER =
  "/media/social-encrypted/7/223e4567-e89b-42d3-a456-426614174000.jpg.enc";

beforeEach(() => {
  fixture.sources = [];
  fixture.players = [];
});

describe("PostVideo lazy playback", () => {
  it("shows only the poster and never requests the video until play is pressed", async () => {
    const tree = await renderTree(
      createElement(PostVideo, {
        uri: VIDEO,
        poster: POSTER,
        accessibilityLabel: "Video from Ari",
      }),
    );
    expect(byType(tree, "VideoView")).toHaveLength(0);
    expect(fixture.sources).toHaveLength(0);
    const poster = byType(tree, "MediaImage")[0];
    expect(poster.props.source).toEqual({ uri: POSTER });
    const play = byType(tree, "Pressable")[0];
    expect(play.props.accessibilityRole).toBe("button");
    expect(play.props.accessibilityLabel).toBe("Play Video from Ari");

    await press(play);
    expect(byType(tree, "VideoView")).toHaveLength(1);
    expect(byType(tree, "MediaImage")).toHaveLength(0);
    expect(fixture.sources.at(-1)).toEqual({
      uri: `https://api.test/api${VIDEO}`,
      useCaching: false,
    });
    expect(fixture.players.at(-1)?.play).toHaveBeenCalled();
    expect(fixture.players.at(-1)?.loop).toBe(true);
  });

  it("renders a neutral play card for older videos without a poster", async () => {
    const tree = await renderTree(
      createElement(PostVideo, {
        uri: VIDEO,
        accessibilityLabel: "Video from Ari",
      }),
    );
    expect(byType(tree, "MediaImage")).toHaveLength(0);
    expect(byType(tree, "VideoView")).toHaveLength(0);
    expect(byType(tree, "Icon")[0].props.name).toBe("play");
    expect(fixture.sources).toHaveLength(0);
  });
});
