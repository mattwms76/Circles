import { act } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCirclesLive } from "../hooks/circles-provider/use-circles-live";
import { setLocale } from "../lib/i18n";
import { renderTree, rerender } from "./helpers/render-tree";
const mocks = vi.hoisted(() => ({
  register: vi.fn(
    async (_register: unknown, _userId: number, _prompt: boolean) => "token",
  ),
  connect: vi.fn(() => ({ close: vi.fn() })),
}));
vi.mock("../lib/push-registration", () => ({
  registerForPushNotifications: mocks.register,
  subscribeToPushResponses: () => () => undefined,
}));
vi.mock("../lib/realtime-client", () => ({ connectRealtime: mocks.connect }));
vi.mock("../lib/live-chat-refresh", () => ({
  activeChatConversationId: () => null,
  shouldRefreshActiveChatThread: () => false,
}));
vi.mock("../lib/live-chat-realtime-apply", () => ({
  applyHealthyRealtimeEvent: vi.fn(),
  invalidateForRealtimeEvent: vi.fn(),
}));
vi.mock("../lib/live-realtime-apply", () => ({
  applyLiveRealtimeEvent: vi.fn(),
}));
const utils = { client: { push: { register: { mutate: vi.fn() } } } };
function Harness({ actor }: { actor: number }) {
  useCirclesLive({
    utils,
    credentialAdmissionSnapshot: { generation: actor },
    authState: "authenticated",
    visibleUser: { id: actor },
  } as never);
  return null;
}
afterEach(() => {
  act(() => setLocale("en"));
  vi.clearAllMocks();
});
describe("mounted push locale propagation", () => {
  it("updates registration on locale changes without reopening realtime and never re-prompts for locale-only changes", async () => {
    const renderer = await renderTree(<Harness actor={1} />);
    expect(mocks.register.mock.calls[0]?.[1]).toBe(1);
    expect(mocks.register.mock.calls[0]?.[2]).toBe(true);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    await act(async () => setLocale("es"));
    expect(mocks.register).toHaveBeenCalledTimes(2);
    expect(mocks.register.mock.calls[1]?.[2]).toBe(false);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    await rerender(renderer, <Harness actor={2} />);
    expect(mocks.register.mock.calls[2]?.[1]).toBe(2);
    expect(mocks.register.mock.calls[2]?.[2]).toBe(true);
    await act(async () => {
      renderer.unmount();
    });
  });
});
