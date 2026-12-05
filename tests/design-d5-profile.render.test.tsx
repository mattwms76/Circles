import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  byType,
  press,
  renderTree,
  rerender,
} from "./helpers/render-tree";
import { setLocale } from "../lib/i18n";

const fixture = vi.hoisted(() => ({
  actor: 9101,
  width: 390,
  fontScale: 1,
  push: vi.fn(),
  logout: vi.fn(),
  update: vi.fn(),
  profile: {
    id: 9101,
    name: "Synthetic own profile with a long complete name",
    handle: "synthetic",
    bio: "User authored bio",
    avatar: "owned-avatar",
    followers: 2,
    following: 1,
  },
  fetched: true,
}));
vi.mock("react-native", () => ({
  View: "View",
  useWindowDimensions: () => ({
    width: fixture.width,
    fontScale: fixture.fontScale,
  }),
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: fixture.push }) }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: { id: fixture.actor },
    authState: "authenticated",
    requireAuth: (action: () => void) => action(),
    logout: fixture.logout,
    notify: vi.fn(),
  }),
}));
vi.mock("../hooks/use-scoped-ui-operation", () => ({
  useScopedUiOperation: () => ({
    capture: () => ({ actorId: fixture.actor }),
    isCurrent: () => true,
  }),
}));
vi.mock("../hooks/server/use-profile-query", () => ({
  useProfileQuery: () => ({
    profile: {
      data: fixture.profile,
      isFetchedAfterMount: fixture.fetched,
      isFetching: false,
      refetch: vi.fn(),
    },
  }),
}));
vi.mock("../hooks/server/use-profile-feed", () => ({
  useProfileFeed: () => ({
    feed: {
      data: {
        pages: [
          {
            items: [
              { id: 9401, author: { id: 9101 }, text: "Personal moment" },
            ],
            nextCursor: null,
          },
        ],
      },
      refetch: vi.fn(),
    },
  }),
}));
vi.mock("../hooks/server/use-own-profile-actions-data", () => ({
  useOwnProfileActionsData: () => ({
    utils: {},
    updateMutation: { mutateAsync: fixture.update },
  }),
}));
vi.mock("../lib/source-query-invalidation", () => ({
  invalidateProfileViews: vi.fn(),
}));
vi.mock("../components/media-image", () => ({ Image: "Image" }));
vi.mock("../components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("../components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("../hooks/use-shell-back-control", () => ({
  InPageBackControl: "Back",
}));
vi.mock("../components/post-card", () => ({
  PostCard: ({ post }: { post: { text: string } }) =>
    createElement("Moment", null, post.text),
}));
vi.mock("../components/person-safety-menu", () => ({
  PersonSafetyMenu: () => null,
}));
vi.mock("../components/profile/profile-edit-modal", () => ({
  ProfileEditModal: (props: object) => createElement("ProfileEditor", props),
}));
vi.mock("../components/profile/language-picker", async () => {
  const { t, setLocale } = await import("../lib/i18n");
  return {
    LanguagePicker: ({ inline }: { inline: boolean }) =>
      createElement(
        "LanguageOptions",
        { inline },
        createElement("Button", {
          title: "Español",
          onPress: () => setLocale("es"),
        }),
        createElement("Text", null, t("profile.chooseLanguage")),
      ),
  };
});
vi.mock("../components/safety-actions", () => ({
  BlockedAndMutedPeople: () =>
    createElement("SafetyList", null, "Synthetic populated blocked/muted list"),
}));
vi.mock("../components/account-data-controls", () => ({
  AccountDataControls: () =>
    createElement(
      "DataRights",
      null,
      createElement("Button", { title: "Download data", onPress: vi.fn() }),
      createElement("Button", { title: "Delete account", onPress: vi.fn() }),
    ),
}));
vi.mock("../components/circles-ui", () => ({
  Heading: "Text",
  T: "Text",
  View: "View",
  Button: "Button",
  IconButton: "IconButton",
  Pill: "Pill",
  Empty: "Empty",
  Loading: "Loading",
  C: {},
  s: {},
  photo: { mountains: "mountains" },
}));
vi.mock("../components/status-message", () => ({ StatusMessage: "Status" }));
const { default: ProfileScreen } = await import("../components/profile-screen");
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  fixture.actor = 9101;
  fixture.width = 390;
  fixture.fontScale = 1;
  fixture.fetched = true;
  fixture.push.mockReset();
  fixture.logout.mockReset().mockResolvedValue(undefined);
  setLocale("en");
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});

describe("D5.3 self-profile hierarchy (synthetic host layout, not measured browser/native geometry)", () => {
  it("keeps Spanish moment/saved tabs wrapping at compact enlarged text", async () => {
    fixture.width = 320;
    fixture.fontScale = 2;
    setLocale("es");
    tree = await renderTree(<ProfileScreen />);
    const tabs = byProp(tree, "testID", "profile-content-tabs")[0];
    expect(tabs.props.style).toContainEqual(
      expect.objectContaining({ flexWrap: "wrap", gap: 9 }),
    );
    expect(byProp(tree, "title", "Guardados")).toHaveLength(1);
    expect(byProp(tree, "title", "Momentos")).toHaveLength(1);
    expect(byProp(tree, "title", "Configuración")).toHaveLength(1);
  });

  it.each([
    { width: 320, fontScale: 1 },
    { width: 390, fontScale: 2 },
    { width: 1280, fontScale: 1 },
  ])(
    "keeps content first and all settings at most two deliberate taps at $width / $fontScale",
    async ({ width, fontScale }) => {
      fixture.width = width;
      fixture.fontScale = fontScale;
      tree = await renderTree(<ProfileScreen />);
      expect(byType(tree, "DataRights")).toHaveLength(0);
      expect(byType(tree, "SafetyList")).toHaveLength(0);
      expect(byType(tree, "LanguageOptions")).toHaveLength(0);
      expect(allText(tree)).toContain("Personal moment");
      const top = byProp(tree, "testID", "profile-own-actions")[0];
      expect(
        top
          .findAll((node) => String(node.type) === "Button")
          .map((node) => node.props.title),
      ).toEqual(["Edit profile", "Settings"]);
      expect(byProp(tree, "title", "Settings")[0].props.expanded).toBe(false);
      await press(byProp(tree, "title", "Settings")[0]);
      expect(byProp(tree, "title", "Settings")[0].props.expanded).toBe(true);
      expect(byType(tree, "SafetyList")).toHaveLength(1);
      expect(byType(tree, "DataRights")).toHaveLength(1);
      expect(byType(tree, "LanguageOptions")[0].props.inline).toBe(true);
      for (const [title, route] of [
        ["Account & security", "/account/security"],
        ["Connect email sign-in", "/account/email"],
        ["Notification preferences", "/updates/preferences"],
        ["Edit interests", "/onboarding?edit=1"],
      ]) {
        await press(byProp(tree, "title", title)[0]);
        expect(fixture.push).toHaveBeenLastCalledWith(route);
      }
      await press(byProp(tree, "title", "Sign out")[0]);
      expect(fixture.logout).toHaveBeenCalledOnce();
      await press(byProp(tree, "title", "Español")[0]);
      expect(byProp(tree, "title", "Configuración")[0].props.expanded).toBe(
        true,
      );
      expect(allText(tree)).toContain("User authored bio");
      await press(byProp(tree, "title", "Configuración")[0]);
      expect(byType(tree, "DataRights")).toHaveLength(0);
      expect(byProp(tree, "title", "Guardados")).toHaveLength(1);
    },
  );
  it("opens the existing editor directly, preserves its identity through locale and retains fresh authority blocking", async () => {
    tree = await renderTree(<ProfileScreen />);
    await press(byProp(tree, "title", "Edit profile")[0]);
    const editor = byType(tree, "ProfileEditor")[0];
    expect(editor.props).toMatchObject({
      accountId: 9101,
      canEdit: true,
      profile: fixture.profile,
    });
    await act(async () => setLocale("es"));
    expect(byType(tree, "ProfileEditor")[0]).toBe(editor);
    fixture.fetched = false;
    await rerender(tree, <ProfileScreen />);
    expect(byProp(tree, "title", "Editar perfil")[0].props.disabled).toBe(true);
  });
  it("withholds previous account settings/content under a replacement actor", async () => {
    tree = await renderTree(<ProfileScreen />);
    await press(byProp(tree, "title", "Settings")[0]);
    fixture.actor = 9102;
    await rerender(tree, <ProfileScreen />);
    expect(byType(tree, "DataRights")).toHaveLength(0);
    expect(byType(tree, "Moment")).toHaveLength(0);
    expect(byType(tree, "UserAvatar")).toHaveLength(0);
  });
});

vi.mock("../lib/trpc", () => ({ trpc: {} }));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    subscribe: () => () => undefined,
    getSnapshot: () => ({ admitted: true, hydrated: true, generation: 0 }),
    isGenerationAdmitted: () => true,
  },
}));
