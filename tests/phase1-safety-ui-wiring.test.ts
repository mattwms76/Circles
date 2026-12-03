import { describe, expect, it } from "vitest";
import { chatScreenSource } from "./helpers/chat-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

describe("Phase 1 safety controls are reachable in the app", () => {
  it("offers block and mute on the profile screen and in direct chats", () => {
    // Mute, Report and Block live together in one quiet "⋯" menu on both surfaces.
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toMatch(
      /<PersonSafetyMenu/,
    );
    expect(chatScreenSource()).toMatch(/<PersonSafetyMenu/);
    const menu = readLocalizedSource(
      "components/person-safety-menu.tsx",
      "utf8",
    );
    expect(menu).toMatch(/usePersonSafety\(/);
    expect(menu).toMatch(/safety\.onBlock\(\)/);
    expect(menu).toMatch(/safety\.onMute\(\)/);
    expect(menu).toMatch(/targetType: "user"/);
    const actions = sourceWithDataHooks("components/safety-actions.tsx");
    expect(actions).toMatch(/social\.block\.useMutation/);
    expect(actions).toMatch(/social\.mute\.useMutation/);
    // Block asks for confirmation before it acts.
    expect(actions).toMatch(/confirmAction\(\s*`Block/);
  });

  it("shows pending message requests with accept and decline in the inbox", () => {
    expect(sourceWithDataHooks("app/(tabs)/messages.tsx")).toMatch(
      /<MessageRequests/,
    );
    const requests = sourceWithDataHooks("components/message-requests.tsx");
    expect(requests).toMatch(/respondMessageRequest/);
    expect(requests).toMatch(/Accept/);
    expect(requests).toMatch(/Decline/);
  });

  it("lets people undo blocks and mutes from their own profile", () => {
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toMatch(
      /<BlockedAndMutedPeople/,
    );
    expect(sourceWithDataHooks("components/safety-actions.tsx")).toMatch(
      /Unblock/,
    );
  });
});
