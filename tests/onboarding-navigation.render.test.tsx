import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderTree } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  authState: "authenticated",
  user: { id: 5 } as { id: number } | null,
  pathname: "/",
  navigationKey: "root" as string | undefined,
  status: {
    isFetching: false,
    isError: false,
    isFetchedAfterMount: true,
    data: { userId: 5, completedAt: null } as {
      userId: number;
      completedAt: string | null;
    } | null,
  },
  ageState: "accepted" as "accepted" | "required" | null,
  enabledSeen: [] as boolean[],
  ageEnabledSeen: [] as boolean[],
  replace: vi.fn(),
}));

vi.mock("expo-router", () => ({
  usePathname: () => fixture.pathname,
  useRootNavigationState: () =>
    fixture.navigationKey ? { key: fixture.navigationKey } : undefined,
  useRouter: () => ({ replace: fixture.replace }),
}));
vi.mock("@/hooks/circles-context-core", () => ({
  useCircles: () => ({ authState: fixture.authState, user: fixture.user }),
}));
vi.mock("../hooks/server/use-onboarding-navigation-data", () => ({
  useOnboardingNavigationData: ({ enabled }: { enabled: boolean }) => {
    fixture.enabledSeen.push(enabled);
    return { status: fixture.status };
  },
}));
vi.mock("../hooks/server/use-age-gate-data", () => ({
  useAgeGateData: ({ signedIn }: { signedIn: boolean }) => {
    fixture.ageEnabledSeen.push(signedIn);
    return {
      status: {
        data: fixture.ageState ? { state: fixture.ageState } : undefined,
      },
    };
  },
}));

const { OnboardingNavigation } =
  await import("../components/onboarding-navigation");

async function mount() {
  await renderTree(createElement(OnboardingNavigation));
}

beforeEach(() => {
  fixture.authState = "authenticated";
  fixture.user = { id: 5 };
  fixture.pathname = "/";
  fixture.navigationKey = "root";
  fixture.status = {
    isFetching: false,
    isError: false,
    isFetchedAfterMount: true,
    data: { userId: 5, completedAt: null },
  };
  fixture.ageState = "accepted";
  fixture.enabledSeen = [];
  fixture.ageEnabledSeen = [];
  fixture.replace.mockReset();
});

describe("OnboardingNavigation", () => {
  it("sends a signed-in user with unfinished onboarding from home to the wizard", async () => {
    await mount();
    expect(fixture.replace).toHaveBeenCalledExactlyOnceWith("/onboarding");
    expect(fixture.enabledSeen).toEqual([true]);
  });

  it("waits for the mandatory age step before querying or redirecting to optional onboarding", async () => {
    fixture.ageState = "required";
    await mount();
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(fixture.enabledSeen).toEqual([false]);
    expect(fixture.ageEnabledSeen).toEqual([true]);
  });

  it("never hijacks a deep link: only the settled home route may redirect", async () => {
    fixture.pathname = "/circle/9";
    await mount();
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(fixture.enabledSeen).toEqual([false]);
  });

  it("does not query or redirect while signed out or before the account loads", async () => {
    fixture.authState = "anonymous";
    await mount();
    fixture.authState = "authenticated";
    fixture.user = null;
    await mount();
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(fixture.enabledSeen).toEqual([false, false]);
  });

  it.each([
    ["the navigator is not ready", () => (fixture.navigationKey = undefined)],
    ["the status is still fetching", () => (fixture.status.isFetching = true)],
    ["the status failed", () => (fixture.status.isError = true)],
    [
      "the status is cached from before mount",
      () => (fixture.status.isFetchedAfterMount = false),
    ],
    ["there is no status", () => (fixture.status.data = null)],
    [
      "the status belongs to a previous account",
      () => (fixture.status.data = { userId: 4, completedAt: null }),
    ],
    [
      "onboarding is already complete",
      () =>
        (fixture.status.data = {
          userId: 5,
          completedAt: "2026-11-01T00:00:00.000Z",
        }),
    ],
  ])("does not redirect when %s", async (_name, arrange) => {
    arrange();
    await mount();
    expect(fixture.replace).not.toHaveBeenCalled();
  });
});
