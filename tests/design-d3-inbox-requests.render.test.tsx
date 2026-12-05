import { createElement, type ComponentType } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  byType,
  press,
  renderTree,
  rerender,
  type as typeText,
} from "./helpers/render-tree";

const f = vi.hoisted(() => ({
  actor: 9101 as number | null,
  auth: "authenticated",
  trulyEmpty: false,
  inboxError: null as unknown,
  inboxLoading: false,
  requestError: null as unknown,
  requests: [] as unknown[],
  queryInputs: [] as { search: string; filter: string; cursor?: unknown }[],
  respond: vi.fn(async (_input: unknown) => ({ conversationId: 9301 })),
  invalidate: vi.fn(async () => undefined),
  notify: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("react-native", () => ({
  View: "View",
  TextInput: "TextInput",
  Pressable: "Pressable",
  Platform: { OS: "web" },
}));
vi.mock("expo-router", () => ({ useRouter: () => f.router }));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    authState: f.auth,
    user: f.actor === null ? null : { id: f.actor, name: "Ari" },
    notify: f.notify,
    showLogin: vi.fn(),
    refresh: vi.fn(),
  }),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: 1, admitted: true, hydrated: true }),
    isGenerationAdmitted: () => true,
  },
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  Heading: "Heading",
  T: "T",
  Pill: "Pill",
  IconButton: "IconButton",
  Icon: "Icon",
  Avatar: "Avatar",
  Loading: "Loading",
  Empty: "Empty",
  ago: () => "1h",
  C: {},
  s: { row: {}, between: {} },
}));
vi.mock("../hooks/server/use-messages-screen-data", () => ({
  useMessagesScreenData: (input: {
    search: string;
    filter: string;
    cursor?: unknown;
  }) => {
    f.queryInputs.push(input);
    const filtered = input.search.trim() || input.filter !== "All";
    return {
      conversations: {
        data: {
          items:
            f.trulyEmpty || filtered
              ? []
              : [
                  {
                    id: 9301,
                    name: "Known conversation",
                    lastMessage: "Approved message",
                    unread: 1,
                    updatedAt: "2026-12-05",
                    kind: "direct",
                  },
                ],
          nextCursor:
            filtered || input.cursor
              ? null
              : { updatedAt: "2026-12-04", id: 9301 },
        },
        isLoading: f.inboxLoading,
        error: f.inboxError,
        refetch: vi.fn(),
      },
    };
  },
}));
vi.mock("../hooks/server/use-message-requests-data", () => ({
  useMessageRequestsData: () => ({
    requests: { data: f.requests, error: f.requestError },
    respond: { mutateAsync: f.respond, isPending: false },
    utils: {
      social: {
        messageRequests: { invalidate: f.invalidate },
        conversationsPage: { invalidate: f.invalidate },
      },
    },
  }),
}));
const { default: MessagesScreen } = await import("../app/(tabs)/messages");
const { MessageRequests } = await import("../components/message-requests");
const { setLocale } = await import("../lib/i18n");
const trees: ReactTestRenderer[] = [];
async function open(component: ComponentType = MessagesScreen) {
  const tree = await renderTree(createElement(component));
  trees.push(tree);
  return tree;
}
beforeEach(() => {
  f.actor = 9101;
  f.auth = "authenticated";
  f.trulyEmpty = false;
  f.inboxError = null;
  f.inboxLoading = false;
  f.requestError = null;
  f.requests = [];
  f.queryInputs = [];
  f.respond.mockReset().mockResolvedValue({ conversationId: 9301 });
  f.invalidate.mockClear();
  f.notify.mockClear();
  f.router.push.mockClear();
  setLocale("en");
});
afterEach(async () => {
  for (const tree of trees.splice(0)) await act(async () => tree.unmount());
  setLocale("en");
});

describe("D3 inbox/request decisions (actual screen/hooks with host and data doubles)", () => {
  it("one no-match reset clears search/filter and does not resurrect an older cursor", async () => {
    const tree = await open();
    const heading = byType(tree, "Heading")[0].props;
    await press(
      byType(
        tree,
        "Pill",
        (node) => node.props.title === "Older conversations",
      )[0],
    );
    expect(f.queryInputs.at(-1)?.cursor).toBeTruthy();
    await typeText(
      byProp(tree, "accessibilityLabel", "Search conversations")[0],
      "nobody",
    );
    await press(
      byType(tree, "Pill", (node) => node.props.title === "Direct")[0],
    );
    expect(byType(tree, "Empty")[0].props.title).toBe(
      "No conversations match your filters.",
    );
    expect(byType(tree, "Heading")[0].props).toEqual(heading);
    await act(async () => byType(tree, "Empty")[0].props.onAction());
    expect(f.queryInputs.at(-1)).toMatchObject({
      search: "",
      filter: "All",
      cursor: undefined,
    });
    expect(
      byProp(tree, "accessibilityLabel", "Search conversations")[0].props.value,
    ).toBe("");
    expect(
      byType(tree, "Pill", (node) => node.props.title === "All")[0].props
        .selected,
    ).toBe(true);
    expect(allText(tree)).toContain("Known conversation");
    expect(byType(tree, "Empty")).toHaveLength(0);
  });
  it("genuinely empty, loading and failure are not filtered no-matches", async () => {
    f.trulyEmpty = true;
    const tree = await open();
    expect(byType(tree, "Empty")[0].props.title).toBe(
      "It starts with a hello.",
    );
    f.inboxLoading = true;
    await rerender(tree, createElement(MessagesScreen));
    expect(byType(tree, "Empty")).toHaveLength(0);
    expect(byType(tree, "Loading")).toHaveLength(1);
    f.inboxLoading = false;
    f.inboxError = new Error("private transport diagnostics");
    await rerender(tree, createElement(MessagesScreen));
    expect(byType(tree, "Empty")[0].props.title).toBe(
      "Your inbox is unavailable right now.",
    );
    expect(allText(tree)).not.toContain("private transport diagnostics");
  });
  it("same-name sender profile actions use each sender ID without accepting or exposing an injected body", async () => {
    f.requests = [
      {
        id: 1,
        from: { id: 9121, name: "Alex" },
        text: "PRE-CONSENT PRIVATE BODY",
      },
      { id: 2, from: { id: 9122, name: "Alex" }, text: "SECOND PRIVATE BODY" },
    ];
    const tree = await open(MessageRequests);
    const profiles = byType(
      tree,
      "Button",
      (node) => node.props.title === "View profile",
    );
    expect(profiles).toHaveLength(2);
    for (const profile of profiles) await press(profile);
    expect(f.router.push.mock.calls).toEqual([
      ["/person/9121"],
      ["/person/9122"],
    ]);
    expect(f.respond).not.toHaveBeenCalled();
    expect(allText(tree)).not.toContain("PRIVATE BODY");
    expect(allText(tree)).toContain(
      "Accept opens a private chat. Decline is silent",
    );
    await press(
      byType(tree, "Button", (node) => node.props.title === "Accept")[1],
    );
    expect(f.respond).toHaveBeenCalledWith({ requestId: 2, accept: true });
    expect(f.router.push).toHaveBeenLastCalledWith("/chat/9301");
    f.router.push.mockClear();
    await press(
      byType(tree, "Button", (node) => node.props.title === "Decline")[0],
    );
    expect(f.respond).toHaveBeenLastCalledWith({ requestId: 1, accept: false });
    expect(f.router.push).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("a replacement actor cannot adopt a late request acceptance or its navigation", async () => {
    f.requests = [{ id: 1, from: { id: 9121, name: "Alex" } }];
    let resolve!: (result: { conversationId: number }) => void;
    f.respond.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const tree = await open(MessageRequests);
    await act(async () => {
      void byType(
        tree,
        "Button",
        (node) => node.props.title === "Accept",
      )[0].props.onPress();
    });
    f.actor = 9102;
    await rerender(tree, createElement(MessageRequests));
    await act(async () => resolve({ conversationId: 9301 }));
    expect(f.router.push).not.toHaveBeenCalled();
    expect(f.invalidate).not.toHaveBeenCalled();
  });
  it("Spanish decisions and profile actions rerender without exposing body or making a request", async () => {
    f.requests = [{ id: 1, from: { id: 9121, name: "Alex" } }];
    const tree = await open(MessageRequests);
    await act(async () => setLocale("es"));
    expect(allText(tree)).toContain("Aceptar abre un chat privado");
    expect(
      byType(tree, "Button", (node) => node.props.title === "Ver perfil")[0]
        .props.accessibilityLabel,
    ).toBe("Ver el perfil de Alex");
    expect(f.respond).not.toHaveBeenCalled();
  });
  it("guest and denied request reads hide cached request controls", async () => {
    f.requests = [{ id: 1, from: { id: 9121, name: "Alex" } }];
    f.auth = "guest";
    f.actor = null;
    const tree = await open(MessageRequests);
    expect(byType(tree, "Button")).toHaveLength(0);
    f.auth = "authenticated";
    f.actor = 9101;
    f.requestError = { data: { code: "FORBIDDEN" } };
    await rerender(tree, createElement(MessageRequests));
    expect(byType(tree, "Button")).toHaveLength(0);
  });
});
