import { createElement, type ReactElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  press,
  type,
  allText,
  flush,
  rerender,
} from "./helpers/render-tree";
const fixture = vi.hoisted(() => ({
  actor: 7 as number | null,
  authState: "authenticated",
  generation: 0,
  admitted: true,
  circle: {
    id: 9,
    name: "Warm circle",
    description: "Together",
    category: "Food",
    privacy: "private",
    ownerId: 7,
    role: "owner",
    joined: true,
    memberCount: 2,
    image: "",
    color: "",
  },
  fresh: true,
  roleReply: "owner",
  update: vi.fn(),
  transfer: vi.fn(),
  remove: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  preview: vi.fn(),
  accept: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  showLogin: vi.fn(),
  intent: vi.fn(),
  previewData: {
    status: "ready",
    circle: {
      id: 9,
      name: "Warm circle",
      description: "Together",
      category: "Food",
      privacy: "private",
      image: "",
      color: "",
    },
    expiresAt: "2099-01-01",
    action: "request_approval",
  } as Record<string, unknown>,
}));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  View: "View",
  Share: { share: vi.fn(async () => {}) },
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: fixture.push, replace: fixture.replace }),
  useLocalSearchParams: () => ({ token: "a".repeat(43) }),
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor } : null,
    authState: fixture.authState,
    showLogin: fixture.showLogin,
  }),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      admitted: fixture.admitted,
      hydrated: true,
      generation: fixture.generation,
    }),
    isGenerationAdmitted: (generation: number) =>
      fixture.admitted && fixture.generation === generation,
  },
}));
vi.mock("../lib/invite-intent", () => ({
  rememberInviteAuthIntent: fixture.intent,
}));
vi.mock("../lib/i18n", () => ({
  t: (key: string) => key,
  getLocale: () => "en",
}));
vi.mock("../lib/i18n/use-locale", () => ({ useLocale: () => {} }));
vi.mock("../lib/i18n/labels", () => ({
  circleCategoryLabel: (value: string) => value,
}));
vi.mock("../components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("../components/circles-ui", () => ({
  Button: "Button",
  Empty: "Empty",
  Heading: "Heading",
  Input: "Input",
  Loading: "Loading",
  Pill: "Pill",
  T: "T",
  C: {},
  s: { card: {}, row: {} },
}));
vi.mock("../components/composer-pill", () => ({ ComposerPill: "Pill" }));
vi.mock("../components/status-message", () => ({
  StatusMessage: ({ message }: { message: string }) =>
    createElement("StatusMessage", {}, message),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        social: {
          circle: {
            query: async () => ({ ...fixture.circle, role: fixture.roleReply }),
          },
          updateCircle: { mutate: fixture.update },
          transferCircle: { mutate: fixture.transfer },
          deleteCircle: { mutate: fixture.remove },
          createInvite: { mutate: fixture.create },
          revokeInvite: { mutate: fixture.revoke },
          previewInvite: { query: fixture.preview },
          acceptInvite: { mutate: fixture.accept },
        },
      },
      social: {
        circle: { invalidate: fixture.invalidate },
        circlesPage: { invalidate: fixture.invalidate },
      },
    }),
    social: {
      circle: {
        useQuery: () => ({
          data: fixture.circle,
          isFetchedAfterMount: fixture.fresh,
          isFetching: false,
          isError: false,
          refetch: async () => ({
            data: { ...fixture.circle, role: fixture.roleReply },
            isError: false,
          }),
        }),
      },
      membersPage: {
        useInfiniteQuery: () => ({
          data: {
            pages: [
              {
                items: [
                  {
                    user: { id: 8, name: "New host", handle: "host" },
                    role: "member",
                  },
                ],
              },
            ],
          },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          hasNextPage: false,
        }),
      },
      invitesPage: {
        useInfiniteQuery: () => ({
          data: {
            pages: [
              {
                items: [
                  {
                    inviteId: 11,
                    uses: 0,
                    maxUses: 10,
                    expiresAt: "2099-01-01",
                    revokedAt: null,
                  },
                ],
              },
            ],
          },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          refetch: fixture.refetch,
          hasNextPage: false,
        }),
      },
      previewInvite: {
        useQuery: () => ({
          data: fixture.previewData,
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          isLoading: false,
          refetch: fixture.refetch,
        }),
      },
    },
  },
}));
const { CircleOwnerSettings } =
  await import("../components/circle-screen/circle-owner-settings");
const { CircleInvitesManager } =
  await import("../components/circle-screen/circle-invites-manager");
const { default: InviteLanding } = await import("../app/invite/[token]");
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  fixture.actor = 7;
  fixture.authState = "authenticated";
  fixture.generation = 0;
  fixture.admitted = true;
  fixture.fresh = true;
  fixture.roleReply = "owner";
  for (const mock of [
    fixture.update,
    fixture.transfer,
    fixture.remove,
    fixture.create,
    fixture.revoke,
    fixture.accept,
    fixture.invalidate,
    fixture.refetch,
    fixture.push,
    fixture.replace,
    fixture.showLogin,
    fixture.intent,
  ])
    mock.mockReset().mockResolvedValue({ success: true });
  fixture.previewData = {
    status: "ready",
    circle: { ...fixture.circle },
    expiresAt: "2099-01-01",
    action: "request_approval",
  };
  fixture.preview
    .mockReset()
    .mockImplementation(async () => fixture.previewData);
  fixture.create.mockResolvedValue({
    circleId: 9,
    inviteId: 11,
    token: "a".repeat(43),
    deepLink: `circles://invite/${"a".repeat(43)}`,
    path: `/invite/${"a".repeat(43)}`,
    expiresAt: "2099-01-01",
    maxUses: 10,
  });
  fixture.accept.mockResolvedValue({
    circleId: 9,
    role: "pending",
    joined: false,
    outcome: "pending",
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
});
async function mount(
  element: ReactElement = createElement(CircleOwnerSettings, { circleId: 9 }),
) {
  tree = await renderTree(element);
  return tree;
}
describe("mounted owner forms with transport doubles (not PostgreSQL/native proof)", () => {
  it("requires fresh current owner role before editing and rechecks before mutation", async () => {
    fixture.fresh = false;
    const view = await mount();
    expect(
      byProp(view, "title", "Save circle settings")[0].props.disabled,
    ).toBe(true);
    fixture.fresh = true;
    await rerender(view, createElement(CircleOwnerSettings, { circleId: 9 }));
    fixture.roleReply = "moderator";
    await press(byProp(view, "title", "Save circle settings")[0]);
    await flush();
    expect(fixture.update).not.toHaveBeenCalled();
    expect(allText(view)).toContain("This action could not be confirmed");
  });
  it("saves canonical values only after explicit save and current role check", async () => {
    const view = await mount();
    await type(byProp(view, "label", "Circle name")[0], "New name");
    expect(fixture.update).not.toHaveBeenCalled();
    await press(byProp(view, "title", "Save circle settings")[0]);
    await flush();
    expect(fixture.update).toHaveBeenCalledWith({
      circleId: 9,
      viewerScope: 7,
      name: "New name",
      description: "Together",
      category: "Food",
      privacy: "private",
    });
  });
  it("handover requires selected approved member and a second confirm; cancel writes nothing", async () => {
    const view = await mount();
    await press(byProp(view, "title", "New host (@host)")[0]);
    await press(byProp(view, "title", "Review ownership handover")[0]);
    expect(fixture.transfer).not.toHaveBeenCalled();
    await press(byProp(view, "title", "common.cancel")[0]);
    expect(fixture.transfer).not.toHaveBeenCalled();
    await press(byProp(view, "title", "Review ownership handover")[0]);
    await press(byProp(view, "title", "Confirm ownership handover")[0]);
    await flush();
    expect(fixture.transfer).toHaveBeenCalledWith({
      circleId: 9,
      userId: 8,
      viewerScope: 7,
    });
  });
  it("deletion needs exact typed circle name and preserves retention refusal", async () => {
    fixture.remove.mockRejectedValue(
      new Error("Deletion blocked by retained third-party evidence"),
    );
    const view = await mount();
    await press(byProp(view, "title", "Review circle deletion")[0]);
    expect(
      byProp(view, "title", "Confirm permanent circle deletion")[0].props
        .disabled,
    ).toBe(true);
    await type(
      byProp(view, "label", "Type Warm circle to confirm circle deletion")[0],
      "Warm circle",
    );
    await press(byProp(view, "title", "Confirm permanent circle deletion")[0]);
    await flush();
    expect(fixture.remove).toHaveBeenCalledWith({
      circleId: 9,
      viewerScope: 7,
    });
    expect(allText(view)).toContain(
      "Open reports, appeals or retained content can block deletion",
    );
    expect(fixture.replace).not.toHaveBeenCalled();
  });
});
describe("mounted token invite issuer and landing", () => {
  it("keeps ambiguous issue identity visible through inventory review instead of assuming failure", async () => {
    fixture.create.mockRejectedValue(new Error("lost response"));
    const view = await mount(
      createElement(CircleInvitesManager, { actorId: 7, circleId: 9 }),
    );
    await press(byProp(view, "title", "Create invitation")[0]);
    await flush();
    expect(allText(view)).toContain("may have committed");
    expect(byProp(view, "title", "Create invitation")[0].props.disabled).toBe(
      true,
    );
    await press(
      byProp(
        view,
        "title",
        "I reviewed the inventory — allow a new invitation",
      )[0],
    );
    expect(byProp(view, "title", "Create invitation")[0].props.disabled).toBe(
      false,
    );
  });
  it("revoke requires confirmation and cancel is read-only", async () => {
    const view = await mount(
      createElement(CircleInvitesManager, { actorId: 7, circleId: 9 }),
    );
    await press(byProp(view, "title", "Revoke invitation #11")[0]);
    expect(fixture.revoke).not.toHaveBeenCalled();
    await press(byProp(view, "title", "common.cancel")[0]);
    expect(fixture.revoke).not.toHaveBeenCalled();
    await press(byProp(view, "title", "Revoke invitation #11")[0]);
    await press(byProp(view, "title", "Confirm invitation revocation")[0]);
    await flush();
    expect(fixture.revoke).toHaveBeenCalledWith({
      circleId: 9,
      inviteId: 11,
      viewerScope: 7,
    });
  });
  it("never autoaccepts and private acceptance remains pending host approval", async () => {
    const view = await mount(createElement(InviteLanding));
    expect(fixture.accept).not.toHaveBeenCalled();
    await press(byProp(view, "title", "Request host approval")[0]);
    await flush();
    expect(fixture.preview).toHaveBeenCalledWith({
      token: "a".repeat(43),
      viewerScope: 7,
    });
    expect(fixture.accept).toHaveBeenCalledWith({
      token: "a".repeat(43),
      viewerScope: 7,
    });
    expect(allText(view)).toContain("pending host approval");
    expect(fixture.push).not.toHaveBeenCalled();
  });
  it("fences delayed preview after actor remount and never accepts under B", async () => {
    let resolve!: (value: unknown) => void;
    fixture.preview.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mount(createElement(InviteLanding));
    await press(byProp(view, "title", "Request host approval")[0]);
    fixture.actor = 8;
    await rerender(view, createElement(InviteLanding));
    await act(async () => resolve(fixture.previewData));
    expect(fixture.accept).not.toHaveBeenCalled();
  });
  it("records deliberate authentication intent without accepting or revealing private content", async () => {
    fixture.actor = null;
    fixture.authState = "guest";
    fixture.previewData = { status: "authentication_required" };
    const view = await mount(createElement(InviteLanding));
    await press(byProp(view, "title", "common.signIn")[0]);
    await flush();
    expect(fixture.intent).toHaveBeenCalled();
    expect(fixture.showLogin).toHaveBeenCalled();
    expect(fixture.accept).not.toHaveBeenCalled();
    expect(allText(view)).not.toContain("Together");
  });
});
