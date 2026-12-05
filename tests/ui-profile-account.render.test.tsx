import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  press,
  type,
  flush,
  rerender,
} from "./helpers/render-tree";
const fixture = vi.hoisted(() => ({
  actor: 7 as number | null,
  generation: 0,
  admitted: true,
  export: vi.fn(),
  page: vi.fn(),
  remove: vi.fn(),
  logout: vi.fn(),
  deliver: vi.fn(),
  capture: vi.fn(),
  proof: vi.fn(),
  notify: vi.fn(),
  replace: vi.fn(),
  linked: false,
  googleReady: false,
  availability: vi.fn(),
  startGoogle: vi.fn(),
  cancelGoogle: vi.fn(),
  drainEmail: vi.fn(),
}));
vi.mock("react-native", () => ({
  View: "View",
  Platform: { OS: "ios" },
  Share: { share: fixture.deliver },
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: fixture.replace }),
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor } : null,
    authState: fixture.actor ? "authenticated" : "guest",
    notify: fixture.notify,
    logout: fixture.logout,
    signOutDeletedAccount: fixture.logout,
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
      fixture.admitted && generation === fixture.generation,
  },
}));
vi.mock("../hooks/server/use-account-data-controls-data", () => ({
  useAccountDataControlsData: () => ({
    exportData: { mutateAsync: fixture.export },
    deleteAccount: { mutateAsync: fixture.remove },
    fetchExportSection: fixture.page,
  }),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    auth: {
      security: {
        useQuery: () => ({
          data: {
            emailSignInLinked: true,
            emailAuthAvailable: true,
            accountEmail: "synthetic@example.test",
          },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          refetch: vi.fn(),
        }),
      },
    },
    account: {
      googleSecurity: {
        useQuery: () => ({
          data: {
            linked: fixture.linked,
            availability: { ready: fixture.googleReady },
          },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
        }),
      },
    },
  },
}));
vi.mock("../lib/google-auth-client", () => ({
  readGoogleDeletionProof: fixture.proof,
  getGoogleAuthAvailability: fixture.availability,
  startGoogleAuth: fixture.startGoogle,
  cancelAndDrainGoogleAuth: fixture.cancelGoogle,
}));
vi.mock("../lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: fixture.drainEmail,
}));
vi.mock("../lib/erasure-receipt-handoff", () => ({
  captureErasureReceipt: fixture.capture,
}));
vi.mock("../components/safety-actions", () => ({
  confirmAction: async () => true,
}));
vi.mock("../components/circles-ui", () => ({
  Button: "Button",
  Input: "Input",
  T: "T",
  C: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../lib/i18n", async (original) => {
  const actual = await original<typeof import("../lib/i18n")>();
  return {
    ...actual,
    t: (key: string) =>
      /\.d[16]/.test(key)
        ? actual.t(key as import("../lib/i18n").PlainMessageKey)
        : key,
  };
});
const { AccountDataControls } =
  await import("../components/account-data-controls");
const { AccountDeletionContinuationProvider } =
  await import("../components/account-deletion-continuation");
function AccountFixture() {
  return createElement(
    AccountDeletionContinuationProvider,
    null,
    createElement(AccountDataControls),
  );
}
const { GoogleAuthControl } = await import("../components/google-auth-control");
let tree: ReactTestRenderer | null = null;
const receipt = {
  receipt: "r".repeat(43),
  localDeleted: true,
  upstream: "pending",
  retryAvailable: true,
  retryAfterSeconds: null,
};
beforeEach(() => {
  fixture.actor = 7;
  fixture.generation = 0;
  fixture.admitted = true;
  fixture.linked = false;
  fixture.googleReady = false;
  for (const mock of [
    fixture.page,
    fixture.remove,
    fixture.logout,
    fixture.deliver,
    fixture.capture,
    fixture.proof,
    fixture.notify,
    fixture.replace,
    fixture.startGoogle,
    fixture.cancelGoogle,
    fixture.drainEmail,
  ])
    mock.mockReset().mockResolvedValue(undefined);
  fixture.proof.mockResolvedValue(null);
  fixture.export.mockReset().mockResolvedValue({ exportActorId: 7, posts: [] });
  fixture.remove.mockResolvedValue({ deleted: true, erasureReceipt: receipt });
  fixture.availability.mockReset().mockResolvedValue({
    enabled: false,
    ready: false,
    protocol: "google_oidc",
    reason: "disabled",
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
});
async function mountAccount() {
  tree = await renderTree(createElement(AccountFixture));
  return tree;
}
async function reviewDelete(view: ReactTestRenderer) {
  await press(byProp(view, "title", "account.deleteMyAccount")[0]);
  await flush();
  await type(byProp(view, "label", "Current password")[0], "proof-password");
}
describe("mounted account data controls (mocked HTTP/share seams, not real auth/device proof)", () => {
  it("affinity-binds initial export and delivers only after current actor checks", async () => {
    const view = await mountAccount();
    await press(byProp(view, "title", "account.downloadMyData")[0]);
    await flush();
    expect(fixture.export).toHaveBeenCalledWith({ viewerScope: 7 });
    expect(fixture.deliver).toHaveBeenCalledTimes(1);
  });
  it("does not deliver a late A export under B", async () => {
    let resolve!: (value: unknown) => void;
    fixture.export.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mountAccount();
    await press(byProp(view, "title", "account.downloadMyData")[0]);
    fixture.actor = 8;
    await rerender(view, createElement(AccountFixture));
    await act(async () => resolve({ exportActorId: 7, posts: [] }));
    await flush();
    expect(fixture.deliver).not.toHaveBeenCalled();
    expect(fixture.page).not.toHaveBeenCalled();
    expect(fixture.notify).not.toHaveBeenCalled();
  });
  it("never follows export pages or delivers after unmount", async () => {
    let resolve!: (value: unknown) => void;
    fixture.export.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mountAccount();
    await press(byProp(view, "title", "account.downloadMyData")[0]);
    await act(async () => view.unmount());
    tree = null;
    await act(async () =>
      resolve({
        exportActorId: 7,
        pagination: { pageSize: 1, truncated: { posts: 1 } },
        posts: [],
      }),
    );
    expect(fixture.page).not.toHaveBeenCalled();
    expect(fixture.deliver).not.toHaveBeenCalled();
  });
  it("does not log out B after A's late deletion response", async () => {
    let resolve!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    fixture.actor = 8;
    await rerender(view, createElement(AccountFixture));
    await act(async () => resolve({ deleted: true, erasureReceipt: receipt }));
    expect(fixture.capture).not.toHaveBeenCalled();
    expect(fixture.logout).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
  });
  it("captures the successful receipt and finishes logout after its own polled A-to-guest eviction", async () => {
    let resolve!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    fixture.actor = null;
    await rerender(view, createElement(AccountFixture));
    expect(byProp(view, "title", "account.deleteMyAccountNow")).toHaveLength(0);
    await act(async () => resolve({ deleted: true, erasureReceipt: receipt }));
    await flush();
    expect(fixture.capture).toHaveBeenCalledWith(
      receipt,
      7,
      0,
      expect.any(Function),
    );
    expect(fixture.logout).toHaveBeenCalledTimes(1);
    expect(fixture.replace).toHaveBeenCalledWith("/account/erasure");
  });
  it("retains a private truthful fallback after guest eviction when both storage and delivery fail", async () => {
    let resolve!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    fixture.capture.mockRejectedValue(new Error("storage locked"));
    fixture.deliver.mockRejectedValue(new Error("share unavailable"));
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    fixture.actor = null;
    await rerender(view, createElement(AccountFixture));
    await act(async () => resolve({ deleted: true, erasureReceipt: receipt }));
    expect(byProp(view, "title", "Save private erasure receipt")).toHaveLength(
      1,
    );
    expect(byProp(view, "title", "Finish secure sign-out")).toHaveLength(1);
    expect(fixture.logout).not.toHaveBeenCalled();
    fixture.actor = 8;
    await rerender(view, createElement(AccountFixture));
    expect(byProp(view, "title", "Save private erasure receipt")).toHaveLength(
      0,
    );
  });
  it("refuses a deletion continuation after explicit competing logout changes its credential generation", async () => {
    let resolve!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    fixture.generation++;
    fixture.actor = null;
    await rerender(view, createElement(AccountFixture));
    await act(async () => resolve({ deleted: true, erasureReceipt: receipt }));
    expect(fixture.capture).not.toHaveBeenCalled();
    expect(fixture.logout).not.toHaveBeenCalled();
  });
  it("captures receipt under A before initiating logout and never claims upstream completion", async () => {
    const order: string[] = [];
    fixture.capture.mockImplementation(async () => {
      order.push("receipt");
    });
    fixture.logout.mockImplementation(async () => {
      order.push("logout");
    });
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    expect(fixture.remove).toHaveBeenCalledWith({
      confirm: "DELETE",
      viewerScope: 7,
      password: "proof-password",
    });
    expect(order).toEqual(["receipt", "logout"]);
    expect(fixture.replace).toHaveBeenCalledWith("/account/erasure");
    expect(fixture.notify).not.toHaveBeenCalled();
  });
  it("does not relabel local deletion as failure when receipt storage and share fail", async () => {
    fixture.capture.mockRejectedValue(new Error("storage locked"));
    fixture.deliver.mockRejectedValue(new Error("share unavailable"));
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    expect(byProp(view, "title", "Save private erasure receipt")).toHaveLength(
      1,
    );
    expect(byProp(view, "title", "Finish secure sign-out")).toHaveLength(1);
    expect(fixture.logout).not.toHaveBeenCalled();
  });
  it("cancel after confirmation writes nothing and clears proof", async () => {
    const view = await mountAccount();
    await reviewDelete(view);
    await press(byProp(view, "title", "common.cancel")[0]);
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(byProp(view, "label", "Current password")).toHaveLength(0);
  });
});
describe("Google configured/unavailable control and owned cancellation", () => {
  it("visibly disables unavailable Google instead of offering false provider success", async () => {
    tree = await renderTree(
      createElement(GoogleAuthControl, { purpose: "sign_in" }),
    );
    expect(
      byProp(tree, "title", "Continue with Google")[0].props.disabled,
    ).toBe(true);
    expect(fixture.startGoogle).not.toHaveBeenCalled();
  });
  it("drains competing email work before starting configured Google and remains pending until callback", async () => {
    fixture.actor = null;
    fixture.availability.mockResolvedValue({
      enabled: true,
      ready: true,
      protocol: "google_oidc",
      reason: null,
    });
    const order: string[] = [];
    fixture.drainEmail.mockImplementation(async () =>
      order.push("email-drain"),
    );
    fixture.startGoogle.mockImplementation(async () =>
      order.push("google-start"),
    );
    tree = await renderTree(
      createElement(GoogleAuthControl, { purpose: "sign_in" }),
    );
    await press(byProp(tree, "title", "Continue with Google")[0]);
    await flush();
    expect(order).toEqual(["email-drain", "google-start"]);
    expect(byProp(tree, "title", "common.cancel")).toHaveLength(1);
    expect(fixture.notify).not.toHaveBeenCalled();
  });
  it("failed durable cancellation keeps the flow pending and reports retry rather than claiming cleared", async () => {
    fixture.availability.mockResolvedValue({
      enabled: true,
      ready: true,
      protocol: "google_oidc",
      reason: null,
    });
    fixture.cancelGoogle.mockRejectedValue(new Error("storage locked"));
    tree = await renderTree(
      createElement(GoogleAuthControl, { purpose: "link" }),
    );
    await press(byProp(tree, "title", "Link Google sign-in")[0]);
    await flush();
    await press(byProp(tree, "title", "common.cancel")[0]);
    await flush();
    expect(byProp(tree, "title", "Link Google sign-in")[0].props.disabled).toBe(
      true,
    );
    expect(
      byProp(
        tree,
        "message",
        "Google cancellation could not clear owned storage. Retry cancellation before changing sign-in methods.",
      ),
    ).toHaveLength(1);
  });
});
