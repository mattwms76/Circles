import React from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  press,
  type,
  allText,
  flush,
  byType,
} from "./helpers/render-tree";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import { setLocale } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";
import { d1Copy, DESIGN_D1_MESSAGES } from "../lib/design-d1-copy";

const fixture = vi.hoisted(() => ({
  platform: "web",
  error: new Error(
    "TRPCClientError: Unexpected token SECRET transport/serialization",
  ),
  retry: vi.fn(),
  confirm: vi.fn(),
  ageConfig: null as null | { onError: (error: Error) => void },
  export: vi.fn(),
  remove: vi.fn(),
  logout: vi.fn(),
  capture: vi.fn(),
  deliver: vi.fn(),
  actor: 9101 as number | null,
  upstream: "pending" as "pending" | "complete" | "unavailable",
  admitted: true,
  generation: 0,
}));
vi.mock("react-native", () => ({
  View: "View",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Modal: "Modal",
  Share: { share: fixture.deliver },
  Platform: {
    get OS() {
      return fixture.platform;
    },
  },
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  useWindowDimensions: () => ({ width: 390 }),
  Alert: { alert: vi.fn() },
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("../components/circles-ui", () => ({
  C: CIRCLES_PALETTES.light,
  Button: "Button",
  Input: "Input",
  T: "T",
  Heading: "Heading",
  Loading: "Loading",
  Empty: "Empty",
  Pill: "Pill",
  Icon: "Icon",
  s: { row: {}, between: {}, divider: {} },
}));
vi.mock("../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("../components/stories-rail", () => ({ StoriesRail: "StoriesRail" }));
vi.mock("../components/graduation-banner", () => ({
  GraduationBanner: "GraduationBanner",
}));
vi.mock("../components/onboarding-entry", () => ({
  OnboardingEntry: "OnboardingEntry",
}));
vi.mock("../components/signed-out-welcome", () => ({
  SignedOutWelcome: "SignedOutWelcome",
}));
vi.mock("../components/age-verification-progress", () => ({
  AgeVerificationProgress: "AgeVerificationProgress",
}));
vi.mock("../components/google-auth-control", () => ({
  GoogleAuthControl: "GoogleAuthControl",
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor, name: "Synthetic" } : null,
    authState: fixture.actor ? "authenticated" : "guest",
    requireAuth: vi.fn(),
    notify: vi.fn(),
    logout: fixture.logout,
    signOutDeletedAccount: fixture.logout,
  }),
}));
vi.mock("../hooks/server/use-home-screen-data", () => ({
  useHomeScreenData: () => ({
    feed: {
      data: undefined,
      isLoading: false,
      isError: true,
      error: fixture.error,
      isFetching: false,
      hasNextPage: false,
      refetch: fixture.retry,
    },
    myProfile: { data: null },
    lives: { data: [] },
  }),
}));
vi.mock("../hooks/server/use-age-gate-data", () => ({
  useAgeGateData: () => ({
    status: { data: { state: "required" }, refetch: vi.fn() },
  }),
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
    useUtils: () => ({
      invalidate: vi.fn(),
      onboarding: { ageStatus: { invalidate: vi.fn() } },
    }),
    onboarding: {
      confirmAge: {
        useMutation: (config: { onError: (error: Error) => void }) => {
          fixture.ageConfig = config;
          return { isPending: false, mutate: fixture.confirm };
        },
      },
    },
    auth: {
      security: {
        useQuery: () => ({
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          data: {
            userId: fixture.actor,
            emailSignInLinked: true,
            emailAuthAvailable: true,
          },
          refetch: vi.fn(),
        }),
      },
    },
    account: {
      googleSecurity: {
        useQuery: () => ({
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          data: { linked: false },
        }),
      },
    },
  },
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    subscribe: () => () => undefined,
    getSnapshot: () => ({
      admitted: fixture.admitted,
      hydrated: true,
      generation: fixture.generation,
    }),
    isGenerationAdmitted: (generation: number) =>
      fixture.admitted && generation === fixture.generation,
  },
}));
vi.mock("../lib/google-auth-client", () => ({
  readGoogleDeletionProof: async () => null,
}));
vi.mock("../lib/erasure-receipt-handoff", () => ({
  captureErasureReceipt: fixture.capture,
  receiveErasureReceipt: async () => ({
    receipt: "r".repeat(43),
    localDeleted: true,
    upstream: fixture.upstream,
    retryAvailable: fixture.upstream === "pending",
    retryAfterSeconds: null,
  }),
}));
vi.mock("../components/safety-actions", () => ({
  confirmAction: async () => true,
}));

const ErasureScreen = (await import("../app/account/erasure")).default;
const { StatusMessage } = await import("../components/status-message");
const HomeScreen = (await import("../app/(tabs)/index")).default;
const { AgeGate } = await import("../components/age-gate");
const { AccountDataControls: RawAccountDataControls } =
  await import("../components/account-data-controls");
const { AccountDeletionContinuationProvider } =
  await import("../components/account-deletion-continuation");
function AccountDataControls() {
  return (
    <AccountDeletionContinuationProvider>
      <RawAccountDataControls />
    </AccountDeletionContinuationProvider>
  );
}
const { SecureSignOutRecoveryModal } =
  await import("../components/circles-provider/secure-sign-out-recovery-modal");
function LocalizedStatus({ message }: { message: string }) {
  useLocale();
  return <StatusMessage message={message} tone="error" />;
}
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  fixture.platform = "web";
  fixture.actor = 9101;
  fixture.admitted = true;
  fixture.generation = 0;
  setLocale("en");
  vi.clearAllMocks();
  fixture.retry.mockResolvedValue(undefined);
  fixture.export.mockRejectedValue(fixture.error);
  fixture.remove.mockRejectedValue(fixture.error);
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});
async function mount(node: React.ReactElement) {
  tree = await renderTree(node);
  return tree;
}

// Real screen/hooks/status components with synthetic transport + RN host primitives. No provider/native proof.
describe("D1 safe recovery rendering and announcement semantics", () => {
  it.each(["en", "es"] as const)(
    "hides transport/serialization errors on Home and wires named retry (%s)",
    async (locale) => {
      setLocale(locale);
      const view = await mount(<HomeScreen />);
      expect(allText(view)).toContain(d1Copy("homeError"));
      expect(allText(view)).not.toMatch(/TRPCClientError|SECRET|serialization/);
      const status = byProp(view, "accessibilityRole", "alert");
      expect(status).toHaveLength(1);
      expect(status[0].props.style.at(-1).color).toBe(
        CIRCLES_PALETTES.light.action,
      );
      await press(byProp(view, "title", d1Copy("homeRetry"))[0]);
      expect(fixture.retry).toHaveBeenCalledOnce();
    },
  );
  it("announces strict impossible-date validation and safe server failure without clearing the entry", async () => {
    const view = await mount(
      <AgeGate>
        <React.Fragment />
      </AgeGate>,
    );
    const date = byProp(view, "placeholder", "2008-05-21")[0];
    await type(date, "2008-02-30");
    await press(byProp(view, "title", "Continue")[0]);
    expect(fixture.confirm).not.toHaveBeenCalled();
    expect(allText(view)).toContain(d1Copy("ageFormat"));
    expect(byProp(view, "accessibilityRole", "alert")).toHaveLength(1);
    await type(date, "2008-05-21");
    await press(byProp(view, "title", "Continue")[0]);
    expect(fixture.confirm).toHaveBeenCalledWith({ dateOfBirth: "2008-05-21" });
    await act(async () => fixture.ageConfig!.onError(fixture.error));
    expect(allText(view)).toContain(d1Copy("ageSaveError"));
    expect(allText(view)).not.toContain("SECRET");
    expect(byProp(view, "placeholder", "2008-05-21")[0].props.value).toBe(
      "2008-05-21",
    );
  });
  it("reports readable export and delete errors rather than raw server text while retaining proof", async () => {
    const view = await mount(<AccountDataControls />);
    await press(byProp(view, "title", "Download my data")[0]);
    await flush();
    expect(byProp(view, "accessibilityRole", "alert")).toHaveLength(1);
    expect(allText(view)).not.toContain("SECRET");
    await press(byProp(view, "title", "Delete my account")[0]);
    await type(byProp(view, "label", "Current password")[0], "synthetic-proof");
    await press(byProp(view, "title", "Delete my account now")[0]);
    await flush();
    expect(allText(view)).toContain(d1Copy("deleteError"));
    expect(allText(view)).not.toContain("TRPCClientError");
    expect(byProp(view, "label", "Current password")[0].props.value).toBe(
      "synthetic-proof",
    );
    expect(fixture.logout).not.toHaveBeenCalled();
    expect(fixture.capture).not.toHaveBeenCalled();
  });
  it.each(["en", "es"] as const)(
    "keeps sign-out blocking, never displays raw diagnostics, and exposes safe optional Details (%s)",
    async (locale) => {
      setLocale(locale);
      const recovery = {
        complete: false,
        blocksAuthenticatedContinuation: true,
        message: "SECRET raw credential-generation",
        remoteStatus: "raw server stack",
        localCredentialStatus: "nativeBearer",
        privateImageCacheStatus: "cache namespace",
        protectedNavigationStatus: "private-id",
        credentialAdmissionStatus: "admission marker",
      };
      const view = await mount(
        <SecureSignOutRecoveryModal
          insets={{ top: 0, bottom: 0, left: 0, right: 0 }}
          logout={fixture.logout}
          logoutPending={false}
          logoutRecovery={recovery}
        />,
      );
      expect(allText(view)).toContain(d1Copy("signOutError"));
      expect(allText(view)).not.toMatch(
        /SECRET|nativeBearer|namespace|private-id|admission marker/,
      );
      expect(allText(view)).not.toContain(d1Copy("signOutDetails"));
      await press(byProp(view, "title", d1Copy("details"))[0]);
      expect(allText(view)).toContain(d1Copy("signOutDetails"));
      expect(allText(view)).not.toContain("raw server stack");
      expect(byProp(view, "accessibilityRole", "alert")).toHaveLength(1);
      await act(async () => byType(view, "Modal")[0].props.onRequestClose());
      expect(byType(view, "Modal")).toHaveLength(1);
      const retry = byType(view, "Button")[0];
      fixture.logout.mockResolvedValue(undefined);
      await press(retry);
      expect(fixture.logout).toHaveBeenCalledOnce();
    },
  );
  it("has matching bilingual interpolation variables for every D1 catalog fragment entry", () => {
    for (const pair of Object.values(DESIGN_D1_MESSAGES)) {
      const vars = (message: string) =>
        [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(vars(pair[0])).toEqual(vars(pair[1]));
      expect(pair[1].trim().length).toBeGreaterThan(0);
    }
  });
  it.each(["pending", "complete", "unavailable"] as const)(
    "renders the existing guest receipt's %s outcome without overclaiming Google deletion",
    async (upstream) => {
      fixture.actor = null;
      fixture.upstream = upstream;
      const view = await mount(<ErasureScreen />);
      await flush();
      const key =
        upstream === "pending"
          ? "erasurePending"
          : upstream === "complete"
            ? "erasureComplete"
            : "erasureUnavailable";
      expect(allText(view)).toContain(d1Copy(key));
      expect(allText(view)).toContain(d1Copy("localDeleted"));
      if (upstream !== "complete")
        expect(allText(view)).not.toContain(d1Copy("erasureComplete"));
      fixture.actor = 9102;
      await act(async () => view.update(<ErasureScreen />));
      expect(allText(view)).not.toContain(d1Copy(key));
      expect(byProp(view, "value", "r".repeat(43))).toHaveLength(0);
      expect(allText(view)).toContain(d1Copy("erasureWait"));
    },
  );
  it("announces a meaningful locale change for a retained fixed error and no duplicate live region", async () => {
    const message = d1Copy("ageSaveError");
    const view = await mount(<LocalizedStatus message={message} />);
    expect(allText(view)).toBe(message);
    await act(async () => setLocale("es"));
    expect(allText(view)).toBe(d1Copy("ageSaveError"));
    expect(byProp(view, "aria-live", "assertive")).toHaveLength(1);
    await act(async () => view.update(<LocalizedStatus message={message} />));
    expect(byProp(view, "aria-live", "assertive")).toHaveLength(1);
  });
});
