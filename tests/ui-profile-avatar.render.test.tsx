import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  press,
  flush,
  rerender,
} from "./helpers/render-tree";
const fixture = vi.hoisted(() => ({
  actor: 7,
  generation: 0,
  admitted: true,
  picker: vi.fn(),
  upload: vi.fn(),
  discard: vi.fn(),
  save: vi.fn(),
  draft: vi.fn(),
  close: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Modal: "Modal",
  ScrollView: "ScrollView",
  View: "View",
}));
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: fixture.picker,
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        social: {
          upload: { mutate: fixture.upload },
          discardUpload: { mutate: fixture.discard },
        },
      },
    }),
  },
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      admitted: fixture.admitted,
      hydrated: true,
      generation: fixture.generation,
    }),
    isGenerationAdmitted: (value: number) =>
      fixture.admitted && value === fixture.generation,
  },
}));
vi.mock("../components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("../components/circles-ui", () => ({
  Heading: "Heading",
  Button: "Button",
  IconButton: "IconButton",
  Input: "Input",
  C: { paper: "#fff" },
  s: { between: {} },
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../lib/i18n", () => ({
  t: (key: string) => key,
  getLocale: () => "en",
}));
const { ProfileEditModal } =
  await import("../components/profile/profile-edit-modal");
let tree: ReactTestRenderer | null = null;
const props = () => ({
  profile: { name: "Actor", handle: "actor", bio: "Bio", avatar: "existing" },
  accountId: fixture.actor,
  editorOuterPadding: 20,
  topInset: 0,
  bottomInset: 0,
  saving: false,
  saveError: null,
  onClose: fixture.close,
  onSave: fixture.save,
  onDraftChange: fixture.draft,
});
beforeEach(() => {
  fixture.actor = 7;
  fixture.generation = 0;
  fixture.admitted = true;
  fixture.picker.mockReset().mockResolvedValue({
    canceled: false,
    assets: [
      {
        uri: "file://photo",
        base64: "aGVsbG8=",
        mimeType: "image/jpeg",
        type: "image",
      },
    ],
  });
  fixture.upload.mockReset().mockResolvedValue({ url: "managed-new" });
  fixture.discard.mockReset().mockResolvedValue({ discarded: true });
  fixture.save.mockReset().mockResolvedValue(true);
  fixture.draft.mockReset();
  fixture.close.mockReset();
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
});
async function mount() {
  tree = await renderTree(createElement(ProfileEditModal, props()));
  return tree;
}
describe("mounted avatar editor (picker/storage transport doubles, not native/provider proof)", () => {
  it("saves text only when no avatar change was intended", async () => {
    const view = await mount();
    await press(byProp(view, "title", "profile.saveProfile")[0]);
    expect(fixture.save).toHaveBeenCalledWith({
      name: "Actor",
      handle: "actor",
      bio: "Bio",
    });
    expect(fixture.discard).not.toHaveBeenCalled();
  });
  it("uploads a picked photo, previews it and saves the actor-owned reference", async () => {
    const view = await mount();
    await press(byProp(view, "title", "Choose profile photo")[0]);
    await flush();
    expect(fixture.upload).toHaveBeenCalledWith({
      base64: "aGVsbG8=",
      mimeType: "image/jpeg",
      viewerScope: 7,
    });
    expect(byProp(view, "uri", "managed-new")).toHaveLength(1);
    await press(byProp(view, "title", "profile.saveProfile")[0]);
    expect(fixture.save).toHaveBeenCalledWith({
      name: "Actor",
      handle: "actor",
      bio: "Bio",
      avatar: "managed-new",
    });
  });
  it("does not upload a cancelled library selection", async () => {
    fixture.picker.mockResolvedValue({ canceled: true });
    const view = await mount();
    await press(byProp(view, "title", "Choose profile photo")[0]);
    await flush();
    expect(fixture.upload).not.toHaveBeenCalled();
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("discards a replacement and explicit cancelled change with original actor affinity", async () => {
    const view = await mount();
    await press(byProp(view, "title", "Choose profile photo")[0]);
    await flush();
    fixture.upload.mockResolvedValue({ url: "replacement" });
    await press(byProp(view, "title", "Replace profile photo")[0]);
    await flush();
    expect(fixture.discard).toHaveBeenCalledWith({
      url: "managed-new",
      viewerScope: 7,
    });
    await press(byProp(view, "title", "Discard photo change")[0]);
    await flush();
    expect(fixture.discard).toHaveBeenCalledWith({
      url: "replacement",
      viewerScope: 7,
    });
  });
  it("never adopts A's late upload after an account-keyed remount", async () => {
    let resolve!: (value: { url: string }) => void;
    fixture.upload.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mount();
    await press(byProp(view, "title", "Choose profile photo")[0]);
    await flush();
    fixture.actor = 8;
    await rerender(
      view,
      createElement(ProfileEditModal, { ...props(), key: "actor:8" }),
    );
    await act(async () => resolve({ url: "late-a" }));
    await flush();
    expect(byProp(view, "uri", "late-a")).toHaveLength(0);
    expect(fixture.discard).toHaveBeenCalledWith({
      url: "late-a",
      viewerScope: 7,
    });
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("rejects a generation-revoked picker before upload dispatch", async () => {
    let resolve!: (value: unknown) => void;
    fixture.picker.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await mount();
    await press(byProp(view, "title", "Choose profile photo")[0]);
    fixture.generation++;
    await act(async () =>
      resolve({
        canceled: false,
        assets: [{ uri: "photo", base64: "aGVsbG8=", mimeType: "image/jpeg" }],
      }),
    );
    expect(fixture.upload).not.toHaveBeenCalled();
  });
});
