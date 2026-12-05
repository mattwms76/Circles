import React from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  byType,
  press,
  type,
  flush,
  rerender,
  allText,
} from "./helpers/render-tree";
import { setLocale } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";
import { d6Copy, DESIGN_D6_MESSAGES } from "../lib/design-d6-copy";
const fixture = vi.hoisted(() => ({
  actor: 9101 as number | null,
  generation: 1,
  admitted: true,
  google: {
    data: { linked: false as boolean | null, availability: { ready: true } },
    isFetchedAfterMount: true,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  security: {
    data: {
      accountEmail: "owner@example.test" as string | null,
      emailSignInLinked: true,
      emailAuthAvailable: true,
    },
    isFetchedAfterMount: true,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  remove: vi.fn(),
  export: vi.fn(),
  logout: vi.fn(),
  capture: vi.fn(),
  deliver: vi.fn(),
  replace: vi.fn(),
  proof: vi.fn(),
  cancel: vi.fn(),
  confirm: vi.fn(),
  hashes: [] as unknown[],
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
    notify: vi.fn(),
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
    isGenerationAdmitted: (g: number) =>
      fixture.admitted && g === fixture.generation,
  },
}));
vi.mock("../hooks/server/use-account-data-controls-data", () => ({
  useAccountDataControlsData: () => ({
    exportData: { mutateAsync: fixture.export },
    deleteAccount: { mutateAsync: fixture.remove },
    fetchExportSection: vi.fn(),
  }),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    account: {
      googleSecurity: {
        useQuery: (
          _input: unknown,
          options: { queryKeyHashFn: (key: unknown) => string },
        ) => {
          fixture.hashes.push(options.queryKeyHashFn(["google"]));
          return fixture.google;
        },
      },
    },
    auth: {
      security: {
        useQuery: (
          _input: unknown,
          options: { queryKeyHashFn: (key: unknown) => string },
        ) => {
          fixture.hashes.push(options.queryKeyHashFn(["security"]));
          return fixture.security;
        },
      },
    },
  },
}));
vi.mock("../lib/google-auth-client", () => ({
  readGoogleDeletionProof: fixture.proof,
  cancelAndDrainGoogleAuth: fixture.cancel,
}));
vi.mock("../lib/erasure-receipt-handoff", () => ({
  captureErasureReceipt: fixture.capture,
}));
vi.mock("../components/safety-actions", () => ({
  confirmAction: fixture.confirm,
}));
vi.mock("../components/google-auth-control", () => ({
  GoogleAuthControl: "GoogleAuthControl",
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
const { AccountDataControls } =
  await import("../components/account-data-controls");
const { AccountDeletionContinuationProvider } =
  await import("../components/account-deletion-continuation");
function LocalizedControls() {
  useLocale();
  return (
    <AccountDeletionContinuationProvider>
      <AccountDataControls />
    </AccountDeletionContinuationProvider>
  );
}
let tree: ReactTestRenderer | null = null;
const receipt = {
  receipt: "r".repeat(43),
  localDeleted: true,
  upstream: "pending",
  retryAvailable: true,
  retryAfterSeconds: null,
};
beforeEach(() => {
  setLocale("en");
  fixture.actor = 9101;
  fixture.generation = 1;
  fixture.admitted = true;
  fixture.google.data = { linked: false, availability: { ready: true } };
  fixture.security.data = {
    accountEmail: "owner@example.test",
    emailSignInLinked: true,
    emailAuthAvailable: true,
  };
  for (const query of [fixture.google, fixture.security]) {
    query.isFetchedAfterMount = true;
    query.isFetching = false;
    query.isError = false;
  }
  fixture.hashes = [];
  vi.resetAllMocks();
  fixture.confirm.mockResolvedValue(true);
  fixture.cancel.mockResolvedValue(undefined);
  fixture.proof.mockResolvedValue(null);
  fixture.remove.mockResolvedValue({ erasureReceipt: receipt });
  fixture.capture.mockResolvedValue(undefined);
  fixture.logout.mockResolvedValue(undefined);
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});
async function mount() {
  tree = await renderTree(<LocalizedControls />);
  await press(byProp(tree, "title", "Delete my account")[0]);
  await flush();
  return tree;
}
const submit = (view: ReactTestRenderer) =>
  byProp(view, "title", "Delete my account now")[0];
describe("D6 account proof (real hooks; synthetic query/storage/share seams, not native/provider proof)", () => {
  it.each(["en", "es"] as const)(
    "labels and protects only password proof, retaining exact bytes (%s)",
    async (locale) => {
      const view = await mount();
      await act(async () => setLocale(locale));
      await flush();
      const input = byProp(view, "label", d6Copy("passwordLabel"))[0];
      expect(input.props).toMatchObject({
        secureTextEntry: true,
        autoComplete: "current-password",
        textContentType: "password",
        autoCorrect: false,
      });
      expect(allText(view)).toContain(d6Copy("passwordHelper"));
      await type(input, "  secret-password  ");
      await press(
        byType(
          view,
          "Button",
          (node) =>
            node.props.title ===
            (locale === "es"
              ? "Eliminar mi cuenta ahora"
              : "Delete my account now"),
        )[0],
      );
      await flush();
      expect(fixture.remove).toHaveBeenCalledWith({
        confirm: "DELETE",
        viewerScope: 9101,
        password: "  secret-password  ",
      });
      expect(fixture.proof).not.toHaveBeenCalled();
    },
  );
  it("shows email visibly with email keyboard/autofill, and sends email only", async () => {
    fixture.security.data.emailSignInLinked = false;
    const view = await mount();
    const input = byProp(view, "label", d6Copy("emailLabel"))[0];
    expect(input.props).toMatchObject({
      secureTextEntry: false,
      keyboardType: "email-address",
      autoCapitalize: "none",
      autoCorrect: false,
      autoComplete: "email",
      textContentType: "emailAddress",
    });
    expect(allText(view)).toContain(d6Copy("emailHelper"));
    expect(byProp(view, "label", d6Copy("passwordLabel"))).toHaveLength(0);
    await type(input, " OWNER@example.test ");
    await press(submit(view));
    await flush();
    expect(fixture.remove).toHaveBeenCalledWith({
      confirm: "DELETE",
      viewerScope: 9101,
      confirmEmail: " OWNER@example.test ",
    });
  });
  it.each([
    "googleError",
    "googleLoading",
    "googleUnknown",
    "securityError",
    "securityLoading",
    "emailUnavailable",
    "noIdentifier",
  ])(
    "does not infer an alternate proof from unresolved authority: %s",
    async (variant) => {
      if (variant === "googleError") fixture.google.isError = true;
      if (variant === "googleLoading")
        fixture.google.isFetchedAfterMount = false;
      if (variant === "googleUnknown") fixture.google.data.linked = null;
      if (variant === "securityError") fixture.security.isError = true;
      if (variant === "securityLoading") fixture.security.isFetching = true;
      if (variant === "emailUnavailable")
        fixture.security.data.emailAuthAvailable = false;
      if (variant === "noIdentifier") {
        fixture.security.data.emailSignInLinked = false;
        fixture.security.data.accountEmail = null;
      }
      const view = await mount();
      expect(submit(view).props.disabled).toBe(true);
      await press(submit(view));
      expect(fixture.remove).not.toHaveBeenCalled();
      expect(byProp(view, "message", d6Copy("methodUnavailable"))).toHaveLength(
        1,
      );
      if (variant !== "securityLoading") {
        await press(byProp(view, "title", d6Copy("refreshProof"))[0]);
        expect(fixture.google.refetch).toHaveBeenCalled();
        expect(fixture.security.refetch).toHaveBeenCalled();
      }
    },
  );
  it("Google link takes precedence even with a password identity and needs an owned proof", async () => {
    fixture.google.data.linked = true;
    const view = await mount();
    expect(byType(view, "GoogleAuthControl")).toHaveLength(1);
    expect(byType(view, "Input")).toHaveLength(0);
    expect(submit(view).props.disabled).toBe(true);
    await press(submit(view));
    expect(fixture.remove).not.toHaveBeenCalled();
    fixture.proof.mockResolvedValue("p".repeat(43));
    await press(byProp(view, "title", "Cancel")[0]);
    await flush();
    await press(byProp(view, "title", "Delete my account")[0]);
    await flush();
    await press(submit(view));
    await flush();
    expect(fixture.remove).toHaveBeenCalledWith({
      confirm: "DELETE",
      viewerScope: 9101,
      googleDeletionProof: "p".repeat(43),
    });
  });
  it("unavailable Google cannot downgrade to password/email", async () => {
    fixture.google.data = { linked: true, availability: { ready: false } };
    const view = await mount();
    expect(submit(view).props.disabled).toBe(true);
    expect(byType(view, "Input")).toHaveLength(0);
    await press(submit(view));
    expect(fixture.remove).not.toHaveBeenCalled();
  });
  it("expired/lost proof after display causes no mutation", async () => {
    fixture.google.data.linked = true;
    fixture.proof.mockResolvedValueOnce("p".repeat(43)).mockResolvedValue(null);
    const view = await mount();
    await press(submit(view));
    await flush();
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(submit(view).props.disabled).toBe(true);
  });
  it("cancel clears all typed proof and owned Google proof; reopen is empty and has zero writes", async () => {
    const view = await mount();
    await type(byProp(view, "label", d6Copy("passwordLabel"))[0], "sensitive");
    await type(
      byProp(view, "label", d6Copy("signInEmailLabel"))[0],
      "other@example.test",
    );
    await press(byProp(view, "title", "Cancel")[0]);
    await flush();
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(fixture.remove).not.toHaveBeenCalled();
    await press(byProp(view, "title", "Delete my account")[0]);
    expect(byProp(view, "label", d6Copy("passwordLabel"))[0].props.value).toBe(
      "",
    );
    expect(
      byProp(view, "label", d6Copy("signInEmailLabel"))[0].props.value,
    ).toBe("");
  });
  it("failed durable cancellation does not claim cleared Google proof or close confirmation", async () => {
    fixture.cancel.mockRejectedValue(new Error("synthetic storage failure"));
    const view = await mount();
    await type(byProp(view, "label", d6Copy("passwordLabel"))[0], "secret");
    await press(byProp(view, "title", "Cancel")[0]);
    await flush();
    expect(byProp(view, "label", d6Copy("passwordLabel"))[0].props.value).toBe(
      "",
    );
    expect(byProp(view, "message", d6Copy("cancelProofError"))).toHaveLength(1);
    expect(fixture.remove).not.toHaveBeenCalled();
    await act(async () => setLocale("es"));
    expect(byProp(view, "message", d6Copy("cancelProofError"))).toHaveLength(1);
    expect(byProp(view, "label", d6Copy("passwordLabel"))[0].props.value).toBe(
      "",
    );
  });
  it("failure and locale changes preserve the draft; transient capability refresh does not adopt it as authority", async () => {
    fixture.remove.mockRejectedValue(new Error("synthetic connection"));
    const view = await mount();
    await type(byProp(view, "label", d6Copy("passwordLabel"))[0], "keep me");
    await press(submit(view));
    await flush();
    await act(async () => setLocale("es"));
    await flush();
    expect(byProp(view, "label", d6Copy("passwordLabel"))[0].props.value).toBe(
      "keep me",
    );
    fixture.security.isFetching = true;
    await rerender(view, <LocalizedControls />);
    expect(byType(view, "Input")).toHaveLength(0);
    fixture.security.isFetching = false;
    await rerender(view, <LocalizedControls />);
    expect(byProp(view, "label", d6Copy("passwordLabel"))[0].props.value).toBe(
      "keep me",
    );
  });
  it("rejects late A deletion under B while retaining receipt-before-logout for A", async () => {
    let resolve!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mount();
    await type(byProp(view, "label", d6Copy("passwordLabel"))[0], "secret");
    await press(submit(view));
    fixture.actor = 9102;
    await rerender(view, <LocalizedControls />);
    await act(async () => resolve({ erasureReceipt: receipt }));
    await flush();
    expect(fixture.capture).not.toHaveBeenCalled();
    expect(fixture.logout).not.toHaveBeenCalled();
    expect(byProp(view, "label", d6Copy("passwordLabel"))).toHaveLength(0);
    expect(fixture.hashes.some((hash) => String(hash).includes("9102"))).toBe(
      true,
    );
  });
  it("captures the private receipt before secure logout without relabeling provider erasure", async () => {
    const order: string[] = [];
    fixture.capture.mockImplementation(async () => {
      order.push("receipt");
    });
    fixture.logout.mockImplementation(async () => {
      order.push("logout");
    });
    const view = await mount();
    await type(byProp(view, "label", d6Copy("passwordLabel"))[0], "secret");
    await press(submit(view));
    await flush();
    expect(order).toEqual(["receipt", "logout"]);
    expect(fixture.replace).toHaveBeenCalledWith("/account/erasure");
  });
  it("keeps matching interpolation variables in bilingual copy", () => {
    for (const [en, es] of Object.values(DESIGN_D6_MESSAGES)) {
      const vars = (m: string) =>
        [...m.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(vars(es)).toEqual(vars(en));
    }
  });
});
