import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { d1Copy } from "../lib/design-d1-copy";

// Actual React server rendering; React Native, storage and transport are explicit doubles.
// This is not browser/device/provider acceptance. The actual Metro export is checked separately.
const fixture = vi.hoisted(() => ({
  readSnapshot: vi.fn(() => ({
    hydrated: true,
    admitted: true,
    generation: 17,
  })),
  readReceipt: vi.fn(),
  readGoogleFlow: vi.fn(),
  query: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  View: "div",
  ActivityIndicator: "span",
}));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "main" }));
vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useGlobalSearchParams: () => ({}),
}));
vi.mock("../components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) =>
    createElement("main", null, children),
}));
vi.mock("../components/screen-metadata", () => ({
  ScreenMetadata: () => null,
}));
vi.mock("../components/circles-ui", () => ({
  Button: "button",
  Heading: "h1",
  Input: "input",
  T: "span",
  C: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: ({ message }: { message: string }) =>
    createElement("p", null, message),
}));
vi.mock("../components/account-data-controls", () => ({
  deliverAccountData: vi.fn(),
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: null,
    authState: "guest",
    completeNativeLoginWithResult: vi.fn(),
  }),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    subscribe: () => () => undefined,
    getSnapshot: fixture.readSnapshot,
    isGenerationAdmitted: () => true,
  },
}));
vi.mock("../lib/erasure-receipt-handoff", () => ({
  receiveErasureReceipt: fixture.readReceipt,
}));
vi.mock("../lib/google-auth-client", () => ({
  clearGoogleFlowIfCurrent: vi.fn(),
  completeNativeGoogleAuth: vi.fn(),
  readGoogleCallbackFlow: fixture.readGoogleFlow,
  saveGoogleDeletionProof: vi.fn(),
}));
vi.mock("../lib/invite-intent", () => ({ takeInviteAuthReturn: vi.fn() }));
vi.mock("../lib/google-callback-return", () => ({
  saveGoogleCallbackReturn: vi.fn(),
  takeGoogleCallbackReturn: vi.fn(),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    useUtils: () => ({ client: { auth: { me: { query: fixture.query } } } }),
  },
}));
vi.mock("../lib/i18n/use-locale", () => ({ useLocale: () => "en" }));

const { default: ErasureScreen } = await import("../app/account/erasure");
const { default: GoogleCallbackScreen } = await import("../app/oauth/google");
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("current account routes during server rendering", () => {
  it("uses the fixed non-admitting erasure snapshot even when a synthetic client snapshot is admitted", () => {
    vi.stubGlobal("window", undefined);
    const html = renderToStaticMarkup(createElement(ErasureScreen));
    expect(html).toContain(d1Copy("erasureWait"));
    expect(html).not.toContain(d1Copy("receiptHeading"));
    expect(fixture.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.readReceipt).not.toHaveBeenCalled();
    expect(fixture.query).not.toHaveBeenCalled();
  });
  it("does not read a browser fragment or start provider/storage work without a window", () => {
    vi.stubGlobal("window", undefined);
    const html = renderToStaticMarkup(createElement(GoogleCallbackScreen));
    expect(html).toContain("Completing secure sign-in");
    expect(fixture.readGoogleFlow).not.toHaveBeenCalled();
    expect(fixture.query).not.toHaveBeenCalled();
  });
});

vi.mock(
  "@/components/screen-metadata",
  async () => import("../components/screen-metadata"),
);
vi.mock(
  "@/components/circles-ui",
  async () => import("../components/circles-ui"),
);
vi.mock(
  "@/components/status-message",
  async () => import("../components/status-message"),
);
vi.mock(
  "@/hooks/circles-context",
  async () => import("../hooks/circles-context"),
);
vi.mock(
  "@/lib/google-auth-client",
  async () => import("../lib/google-auth-client"),
);
