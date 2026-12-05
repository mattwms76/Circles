import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as i18n from "../lib/i18n";
import * as i18nLabels from "../lib/i18n/labels";

/**
 * Deterministic component/effect host using the actual current TSX in memory.
 * Native/transport boundaries are synthetic. This is not a React/native renderer
 * or a device test; unlike marker assertions it executes handlers and deferred
 * success/failure/finally paths, preserves hook state, and commits cleanups.
 */
type Props = Record<string, unknown>;
type Component = (props: Props) => React.ReactNode;
type Element = React.ReactElement<Props>;
type Slot = {
  value?: unknown;
  deps?: readonly unknown[];
  cleanup?: () => void;
  effect?: () => void | (() => void);
};
const sameDeps = (a?: readonly unknown[], b?: readonly unknown[]) =>
  !!a &&
  !!b &&
  a.length === b.length &&
  a.every((value, i) => Object.is(value, b[i]));

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function drain() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
let renderView = (component: Component, props: Props) => component(props);
function find(
  node: React.ReactNode,
  predicate: (element: Element) => boolean,
): Element | undefined {
  for (const child of React.Children.toArray(node)) {
    if (!React.isValidElement<Props>(child)) continue;
    if (predicate(child)) return child;
    // PostCard's markup lives in hook-free PostCard* view components; look through them.
    const view =
      typeof child.type === "function" && /^PostCard/.test(child.type.name)
        ? renderView(child.type as Component, child.props)
        : child.props.children;
    const nested = find(view as React.ReactNode, predicate);
    if (nested) return nested;
  }
}
function labeled(tree: React.ReactNode, label: string): Element {
  const result = find(
    tree,
    (element) =>
      element.props.label === label ||
      element.props.accessibilityLabel === label ||
      element.props.title === label,
  );
  if (!result) throw new Error(`Missing component control: ${label}`);
  return result;
}
function press(tree: React.ReactNode, label: string) {
  (labeled(tree, label).props.onPress as () => void)();
}
function input(tree: React.ReactNode, label: string, value: string) {
  (labeled(tree, label).props.onChangeText as (value: string) => void)(value);
}
function contains(tree: React.ReactNode, text: string) {
  return !!find(tree, (element) => element.props.children === text);
}

function fixture() {
  let active: Host | null = null;
  const hosts: Host[] = [];
  class Host {
    slots: Slot[] = [];
    cursor = 0;
    dirty = false;
    stopped = false;
    lateWrites = 0;
    effects: (() => void)[] = [];
    constructor(readonly component: Component) {
      hosts.push(this);
    }
    render(props: Props): React.ReactNode {
      if (this.stopped) throw new Error("Rendering an unmounted fixture");
      let tree: React.ReactNode;
      for (let pass = 0; pass < 25; pass++) {
        active = this;
        this.cursor = 0;
        this.dirty = false;
        this.effects = [];
        tree = this.component(props);
        active = null;
        if (!this.dirty) {
          for (const commit of this.effects) commit();
          if (!this.dirty) return tree;
        }
      }
      throw new Error("Component render did not converge");
    }
    replayEffects() {
      for (const slot of this.slots) {
        if (!slot.effect) continue;
        slot.cleanup?.();
        slot.cleanup = slot.effect() || undefined;
      }
    }
    unmount() {
      for (const slot of this.slots) slot.cleanup?.();
      this.stopped = true;
    }
  }
  const hooks = {
    ...React,
    useContext: () => null,
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) =>
      snapshot(),
    useLayoutEffect: (
      _work: () => void | (() => void),
      _deps: readonly unknown[],
    ): void => undefined,
    useState(initial: unknown) {
      const host = active!;
      const i = host.cursor++;
      if (!host.slots[i])
        host.slots[i] = {
          value:
            typeof initial === "function"
              ? (initial as () => unknown)()
              : initial,
        };
      return [
        host.slots[i].value,
        (value: unknown) => {
          if (host.stopped) {
            host.lateWrites++;
            return;
          }
          const prior = host.slots[i].value;
          const next =
            typeof value === "function"
              ? (value as (previous: unknown) => unknown)(prior)
              : value;
          if (!Object.is(prior, next)) {
            host.slots[i].value = next;
            host.dirty = true;
          }
        },
      ];
    },
    useRef(initial: unknown) {
      const host = active!;
      const i = host.cursor++;
      if (!host.slots[i]) host.slots[i] = { value: { current: initial } };
      return host.slots[i].value;
    },
    useMemo(work: () => unknown, deps: readonly unknown[]) {
      const host = active!;
      const i = host.cursor++;
      if (!host.slots[i] || !sameDeps(host.slots[i].deps, deps))
        host.slots[i] = { value: work(), deps };
      return host.slots[i].value;
    },
    useCallback(work: () => unknown, deps: readonly unknown[]) {
      return hooks.useMemo(() => work, deps);
    },
    useEffect(work: () => void | (() => void), deps: readonly unknown[]) {
      const host = active!;
      const i = host.cursor++;
      const old = host.slots[i];
      if (!old || !sameDeps(old.deps, deps))
        host.effects.push(() => {
          old?.cleanup?.();
          host.slots[i] = { deps, effect: work, cleanup: work() || undefined };
        });
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;
  const viewHosts = new Map<Component, Host>();
  renderView = (component, props) => {
    let host = viewHosts.get(component);
    if (!host) {
      host = new Host(component);
      viewHosts.set(component, host);
    }
    return host.render(props);
  };
  const commentTask = deferred();
  const profileTask = deferred();
  const commentMutation = {
    isPending: false,
    mutateAsync: vi.fn((_input?: unknown) => commentTask.promise),
  };
  const profileMutation = {
    isPending: false,
    mutateAsync: vi.fn(() => profileTask.promise),
  };
  const noopMutation = {
    isPending: false,
    mutate: vi.fn(),
    mutateAsync: vi.fn(async () => ({})),
  };
  const notify = vi.fn();
  const postInvalidation = vi.fn(async () => undefined);
  const profileInvalidation = vi.fn(async () => undefined);
  const refetchProfile = vi.fn();
  const requireAuth = vi.fn((work: () => void) => work());
  let accountId = 7;
  const retainedData = {
    pages: [
      {
        items: [
          {
            id: 2,
            author: { id: 8, name: "Synthetic author", avatar: null },
            text: "Synthetic retained private comment",
            createdAt: "2026-11-01",
          },
        ],
        nextCursor: null,
      },
    ],
  };
  const query = {
    data: retainedData,
    isFetchedAfterMount: true,
    isFetching: false,
    isLoading: false,
    isError: false,
    isSuccess: true,
    isRefetchError: false,
    isFetchNextPageError: false,
    isFetchingNextPage: false,
    hasNextPage: true,
    error: null as unknown,
    refetch: vi.fn(async () => ({
      isSuccess: true,
      data: retainedData,
      error: null,
    })),
    fetchNextPage: vi.fn(),
  };
  const trpc = {
    useUtils: () => ({
      client: {
        social: {
          reconcileOperation: {
            mutate: async (input: { clientCommentId: string }) => ({
              kind: "comment",
              operationId: input.clientCommentId,
              status: "absent",
              entityId: null,
            }),
          },
          commentOperation: {
            mutate: async (input: { clientCommentId: string }) => {
              await commentMutation.mutateAsync(input);
              return {
                receipt: {
                  kind: "comment",
                  operationId: input.clientCommentId,
                  status: "committed",
                  entityId: 1,
                },
              };
            },
          },
        },
      },
    }),
    social: new Proxy(
      {},
      {
        get: (_, name) =>
          name === "commentsPage"
            ? { useInfiniteQuery: () => query }
            : {
                useMutation: () =>
                  name === "comment"
                    ? commentMutation
                    : name === "updateProfile"
                      ? profileMutation
                      : noopMutation,
              },
      },
    ),
  };
  const ui = {
    C: {},
    s: { row: {}, between: {}, card: {} },
    ago: () => "",
    photo: {},
    ...Object.fromEntries(
      [
        "Button",
        "IconButton",
        "Heading",
        "T",
        "Loading",
        "Empty",
        "Icon",
        "Input",
        "Pill",
      ].map((name) => [name, name]),
    ),
  };
  const root = process.cwd();
  const cache = new Map<string, Record<string, unknown>>();
  function load(file: string, extra = ""): Record<string, unknown> {
    if (cache.has(file + extra)) return cache.get(file + extra)!;
    const code = ts.transpileModule(readFileSync(file, "utf8") + extra, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    const request = (spec: string): unknown => {
      if (spec === "react") return hooks;
      if (spec.includes("use-content-manager-authority"))
        return { useContentManagerAuthority: () => false };
      if (spec.includes("credential-admission"))
        return {
          credentialAdmission: {
            getSnapshot: () => ({
              generation: 1,
              admitted: true,
              hydrated: true,
            }),
            subscribe: () => () => undefined,
            isGenerationAdmitted: () => true,
          },
        };
      if (spec.includes("write-operation-id"))
        return {
          createSecureWriteOperationId: () => "fixture-operation-00001",
        };
      if (spec.includes("text-outbox-context"))
        return { useTextOutbox: () => null };
      if (spec.includes("text-outbox-controls"))
        return {
          TextOutboxLauncher: "TextOutboxLauncher",
          QueueTextButton: "QueueTextButton",
        };
      if (spec === "expo-image-picker")
        return { launchImageLibraryAsync: vi.fn() };
      if (spec.endsWith("/lib/media"))
        return { assetBase64: vi.fn(), supportedMime: vi.fn() };
      if (spec.includes("profile/language-picker"))
        return { LanguagePicker: "LanguagePicker" };

      if (spec === "react/jsx-runtime") return jsx;
      if (spec === "react-native")
        return {
          Platform: { OS: "web" },
          useWindowDimensions: () => ({ width: 400, fontScale: 1 }),
          ...Object.fromEntries(
            [
              "KeyboardAvoidingView",
              "Modal",
              "Pressable",
              "ScrollView",
              "TextInput",
              "View",
            ].map((name) => [name, name]),
          ),
          Share: { share: vi.fn() },
        };
      if (spec === "react-native-safe-area-context")
        return {
          useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
        };
      if (spec === "expo-router")
        return { useRouter: () => ({ push: vi.fn() }) };
      if (spec === "expo-video")
        return {
          useVideoPlayer: () => ({ addListener: () => ({ remove: vi.fn() }) }),
          VideoView: "VideoView",
        };
      if (spec.includes("circles-ui")) return ui;
      if (spec.includes("circles-context"))
        return {
          useCircles: () => ({ user: { id: accountId }, requireAuth, notify }),
        };
      if (spec.includes("media-image"))
        return {
          Image: "Image",
          MediaPlaceholder: "MediaPlaceholder",
          useMediaSource: () => null,
        };
      if (spec.includes("status-message"))
        return { StatusMessage: "StatusMessage" };
      if (spec.includes("user-avatar")) return { UserAvatar: "UserAvatar" };
      if (spec.includes("account-data-controls"))
        return { AccountDataControls: "AccountDataControls" };
      if (spec.includes("report-controls"))
        return {
          ReportButton: "ReportButton",
          ContentActions: "ContentActions",
          ContentActionsMenu: "ContentActionsMenu",
        };
      if (spec.includes("person-safety-menu"))
        return { PersonSafetyMenu: "PersonSafetyMenu" };
      if (spec.includes("safety-actions"))
        return {
          usePersonSafety: () => ({}),
          BlockedAndMutedPeople: "BlockedAndMutedPeople",
          confirmAction: async () => true,
        };
      if (spec.includes("app-shell")) return { AppShell: "AppShell" };
      if (spec === "@/lib/trpc" || spec.endsWith("/lib/trpc")) return { trpc };
      if (spec.includes("source-query-invalidation"))
        return {
          invalidatePostFeeds: postInvalidation,
          invalidateModerationViews: vi.fn(),
          invalidateProfileViews: profileInvalidation,
        };
      if (spec === "./post-card") return { PostCard: "PostCard" };
      if (spec === "./post-video") return { PostVideo: "PostVideo" };
      const path = spec.startsWith("@/")
        ? resolve(root, spec.slice(2))
        : resolve(dirname(file), spec);
      // Copy comes from the real translation layer (English catalog).
      if (path === resolve(root, "lib/i18n")) return i18n;
      if (path === resolve(root, "lib/i18n/labels")) return i18nLabels;
      // Screens subscribe to language changes; this host has no React dispatcher.
      if (path === resolve(root, "lib/i18n/use-locale"))
        return { useLocale: i18n.getLocale };
      if (existsSync(path + ".ts")) return load(path + ".ts");
      if (existsSync(path + ".tsx")) return load(path + ".tsx");
      throw new Error(`Unsupported component import: ${spec}`);
    };
    runInNewContext(`(function(require,module,exports){${code}\n})`, {
      console,
      Set,
      Map,
      Promise,
      Symbol,
      AbortController,
      setTimeout,
      clearTimeout,
    })(request, module, module.exports);
    cache.set(file + extra, module.exports);
    return module.exports;
  }
  const PostCard = load(resolve(root, "components/post-card.tsx"))
    .PostCard as Component;
  const profileExports = load(
    resolve(root, "components/profile-screen.tsx"),
    "\nexport { OwnProfileActions, ProfileEditModal };",
  );
  const OwnProfileActions = profileExports.OwnProfileActions as Component;
  const ProfileEditModal = profileExports.ProfileEditModal as Component;
  const post: Props = {
    id: 44,
    author: { id: 8, name: "Synthetic", handle: "synthetic" },
    circleId: 9,
    circleName: "Synthetic private circle",
    text: "Synthetic post",
    media: null,
    mediaType: "text",
    likes: 0,
    comments: 1,
    liked: false,
    saved: false,
    createdAt: "2026-11-01",
  };
  const card = new Host(PostCard);
  let cardProps = { post };
  const renderCard = () => card.render(cardProps);
  function composeComment() {
    press(renderCard(), "Open 1 comments");
    input(renderCard(), "Comment text", "Synthetic draft");
    return renderCard();
  }
  const profileProps: Props = {
    accountId: 7,
    profile: { id: 7, name: "Synthetic", handle: "synthetic", bio: "" },
    profileEditorScope: "own:7",
    canEdit: true,
    compactOwnProfileActions: false,
    editorOuterPadding: 24,
    topInset: 0,
    bottomInset: 0,
    requireAuth,
    notify,
    refetchProfile,
  };
  const actions = new Host(OwnProfileActions);
  let editor: Host | null = null;
  let editorKey: string | null = null;
  const renderProfile = () => actions.render(profileProps);
  function modal() {
    return find(
      renderProfile(),
      (element) => element.type === ProfileEditModal,
    );
  }
  function renderEditor() {
    const element = modal();
    if (!element) {
      editor?.unmount();
      editor = null;
      editorKey = null;
      throw new Error("Profile editor is closed");
    }
    if (editorKey !== element.key) {
      editor?.unmount();
      editor = new Host(ProfileEditModal);
      editorKey = element.key;
    }
    return editor!.render(element.props);
  }
  function openProfile() {
    press(renderProfile(), "Edit profile");
    return renderEditor();
  }
  function saveProfile() {
    press(renderEditor(), "Save profile");
    return renderProfile();
  }
  function closeProfile() {
    press(renderEditor(), "Close profile editor");
    editor?.unmount();
    editor = null;
    editorKey = null;
    return renderProfile();
  }
  return {
    card,
    post,
    query,
    commentTask,
    profileTask,
    commentMutation,
    profileMutation,
    noopMutation,
    notify,
    postInvalidation,
    profileInvalidation,
    refetchProfile,
    requireAuth,
    renderCard,
    composeComment,
    replacePost: (next: Props) => {
      cardProps = { post: next };
    },
    account: (id: number) => {
      accountId = id;
    },
    actions,
    profileProps,
    renderProfile,
    renderEditor,
    openProfile,
    saveProfile,
    closeProfile,
    modal,
    hosts,
  };
}

function deny(f: ReturnType<typeof fixture>, code = "FORBIDDEN") {
  Object.assign(f.query, {
    isError: true,
    isSuccess: false,
    isRefetchError: true,
    error: { data: { code } },
  });
}
function querySuccess(f: ReturnType<typeof fixture>) {
  Object.assign(f.query, {
    isError: false,
    isRefetchError: false,
    isFetchNextPageError: false,
    isSuccess: true,
    error: null,
  });
}

describe("UI-01 mounted comment operation ownership", () => {
  it("cleans up deferred success across same-post DTO refresh and blocks duplicate presses", async () => {
    const f = fixture();
    const composed = f.composeComment();
    press(composed, "Send comment");
    press(composed, "Send comment");
    await drain();
    expect(f.commentMutation.mutateAsync).toHaveBeenCalledTimes(1);
    expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(false);
    f.replacePost({ ...f.post, likes: 1 });
    f.renderCard();
    f.commentTask.resolve({ id: 3 });
    await drain();
    const tree = f.renderCard();
    expect(labeled(tree, "Comment text").props.editable).toBe(true);
    expect(labeled(tree, "Comment text").props.value).toBe("");
    expect(f.query.refetch).toHaveBeenCalledTimes(1);
    expect(f.postInvalidation).toHaveBeenCalledTimes(1);
    expect(labeled(tree, "Enter a comment to send").props.loading).toBe(false);
  });
  it("cleans up deferred failure after a same-ID refresh and permits retry without losing the draft", async () => {
    const f = fixture();
    press(f.composeComment(), "Send comment");
    f.replacePost({ ...f.post, likes: 2 });
    f.renderCard();
    await drain();
    f.commentTask.reject(new Error("synthetic offline"));
    await drain();
    const tree = f.renderCard();
    expect(labeled(tree, "Comment text").props.editable).toBe(false);
    expect(labeled(tree, "Comment text").props.value).toBe("Synthetic draft");
    expect(labeled(tree, "Send comment").props.disabled).toBe(false);
    expect(f.notify).toHaveBeenCalledOnce();
    expect(f.query.refetch).not.toHaveBeenCalled();
    f.commentMutation.mutateAsync.mockImplementationOnce(async () => ({}));
    press(tree, "Send comment");
    await drain();
    expect(f.commentMutation.mutateAsync).toHaveBeenCalledTimes(2);
    expect(labeled(f.renderCard(), "Comment text").props.value).toBe("");
  });
  it("keeps a closed/reopened comment sheet single-flight but releases its mounted operation", async () => {
    const f = fixture();
    press(f.composeComment(), "Send comment");
    press(f.renderCard(), "Close comments");
    press(f.renderCard(), "Open 1 comments");
    expect(labeled(f.renderCard(), "Sending comment").props.disabled).toBe(
      true,
    );
    f.commentTask.resolve({});
    await drain();
    expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(true);
  });
  it.each(["account", "post"])(
    "invalidates %s A→B→A and prevents old finally from clearing a newer operation",
    async (kind) => {
      const f = fixture();
      press(f.composeComment(), "Send comment");
      if (kind === "account") f.account(10);
      else f.replacePost({ ...f.post, id: 45 });
      f.renderCard();
      if (kind === "account") f.account(7);
      else f.replacePost({ ...f.post });
      expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(true);
      const newer = deferred();
      f.commentMutation.mutateAsync.mockImplementationOnce(() => newer.promise);
      press(f.composeComment(), "Send comment");
      f.renderCard();
      f.commentTask.resolve({});
      await drain();
      expect(labeled(f.renderCard(), "Sending comment").props.disabled).toBe(
        true,
      );
      expect(labeled(f.renderCard(), "Comment text").props.value).toBe(
        "Synthetic draft",
      );
      expect(f.query.refetch).not.toHaveBeenCalled();
      expect(f.postInvalidation).not.toHaveBeenCalled();
      newer.resolve({});
      await drain();
      expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(true);
      expect(f.query.refetch).toHaveBeenCalledOnce();
    },
  );
  it.each(["success", "failure"])(
    "suppresses late %s after unmount",
    async (outcome) => {
      const f = fixture();
      press(f.composeComment(), "Send comment");
      f.renderCard();
      await drain();
      f.card.unmount();
      if (outcome === "success") f.commentTask.resolve({});
      else f.commentTask.reject(new Error("offline"));
      await drain();
      expect(f.card.lateWrites).toBe(0);
      expect(f.query.refetch).not.toHaveBeenCalled();
      expect(f.postInvalidation).not.toHaveBeenCalled();
      expect(f.notify).not.toHaveBeenCalled();
    },
  );
  it("admits the replayed Strict Mode activation after cleanup", async () => {
    const f = fixture();
    f.renderCard();
    f.card.replayEffects();
    press(f.composeComment(), "Send comment");
    f.commentTask.resolve({});
    await drain();
    expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(true);
    expect(f.query.refetch).toHaveBeenCalledOnce();
  });
});

describe("UI-03 comments authority versus retained pages", () => {
  it.each(["UNAUTHORIZED", "FORBIDDEN"])(
    "immediately hides retained rows and gates editor/actions on %s",
    (code) => {
      const f = fixture();
      expect(
        contains(f.composeComment(), "Synthetic retained private comment"),
      ).toBe(true);
      deny(f, code);
      const tree = f.renderCard();
      expect(contains(tree, "Synthetic retained private comment")).toBe(false);
      expect(labeled(tree, "Comment text").props.editable).toBe(false);
      expect(labeled(tree, "Send comment").props.disabled).toBe(true);
      expect(labeled(tree, "Open 1 comments").props.disabled).toBe(true);
      expect(labeled(tree, "Like moment").props.disabled).toBe(true);
      expect(labeled(tree, "Share moment").props.disabled).toBe(true);
      expect(labeled(tree, "Moment options").props.disabled).toBe(true);
      press(tree, "Open 1 comments");
      press(tree, "Send comment");
      press(tree, "Like moment");
      expect(labeled(f.renderCard(), "Comments").props.visible).toBe(false);
      expect(f.commentMutation.mutateAsync).not.toHaveBeenCalled();
      expect(f.noopMutation.mutate).not.toHaveBeenCalled();
    },
  );
  it("does not reopen from retained success data or transient errors after a denial", () => {
    const f = fixture();
    f.composeComment();
    deny(f);
    f.renderCard();
    Object.assign(f.query, {
      error: new Error("offline"),
      isRefetchError: true,
    });
    expect(contains(f.renderCard(), "Synthetic retained private comment")).toBe(
      false,
    );
    querySuccess(f);
    f.replacePost({ ...f.post, likes: 3 });
    expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
      true,
    );
    expect(labeled(f.renderCard(), "Comment text").props.value).toBe(
      "Synthetic draft",
    );
  });
  it("requires a fresh explicit successful read before reopening, even with identical retained DTO data", async () => {
    const f = fixture();
    f.composeComment();
    deny(f);
    f.renderCard();
    const check = deferred<{
      isSuccess: boolean;
      data: typeof f.query.data;
      error: null;
    }>();
    f.query.refetch.mockImplementationOnce(() => check.promise);
    press(f.renderCard(), "Check comment access");
    press(f.renderCard(), "Check comment access");
    expect(f.query.refetch).toHaveBeenCalledOnce();
    querySuccess(f);
    expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
      true,
    );
    check.resolve({ isSuccess: true, data: f.query.data, error: null });
    await drain();
    expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
      false,
    );
    expect(labeled(f.renderCard(), "Comments").props.visible).toBe(false);
    press(f.renderCard(), "Open 1 comments");
    expect(contains(f.renderCard(), "Synthetic retained private comment")).toBe(
      true,
    );
    expect(labeled(f.renderCard(), "Comment text").props.value).toBe(
      "Synthetic draft",
    );
  });
  it.each(["result error", "throw"])(
    "keeps denial latched after a recovery %s",
    async (outcome) => {
      const f = fixture();
      f.composeComment();
      deny(f);
      f.renderCard();
      if (outcome === "throw")
        f.query.refetch.mockRejectedValueOnce(new Error("offline"));
      else
        f.query.refetch.mockResolvedValueOnce({
          isSuccess: false,
          data: f.query.data,
          error: null,
        });
      press(f.renderCard(), "Check comment access");
      await drain();
      expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
        true,
      );
      expect(
        labeled(f.renderCard(), "Check comment access").props.loading,
      ).toBe(false);
    },
  );
  it("does not let an older recovery response release a newer definitive denial", async () => {
    const f = fixture();
    f.composeComment();
    deny(f);
    f.renderCard();
    const check = deferred<{
      isSuccess: boolean;
      data: typeof f.query.data;
      error: null;
    }>();
    f.query.refetch.mockImplementationOnce(() => check.promise);
    press(f.renderCard(), "Check comment access");
    deny(f, "UNAUTHORIZED");
    f.renderCard();
    querySuccess(f);
    check.resolve({ isSuccess: true, data: f.query.data, error: null });
    await drain();
    expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
      true,
    );
    expect(contains(f.renderCard(), "Synthetic retained private comment")).toBe(
      false,
    );
  });
  it("hides retained rows on a definitive comment mutation denial too", async () => {
    const f = fixture();
    press(f.composeComment(), "Send comment");
    f.commentTask.reject({ data: { code: "FORBIDDEN" } });
    await drain();
    expect(contains(f.renderCard(), "Synthetic retained private comment")).toBe(
      false,
    );
    expect(labeled(f.renderCard(), "Comment text").props.editable).toBe(false);
    expect(labeled(f.renderCard(), "Open 1 comments").props.disabled).toBe(
      true,
    );
  });
  it("retains authorized rows and usable composition on transient continuation/network failures", () => {
    const f = fixture();
    f.composeComment();
    Object.assign(f.query, {
      isError: true,
      isSuccess: false,
      isFetchNextPageError: true,
      error: new Error("offline"),
    });
    const tree = f.renderCard();
    expect(contains(tree, "Synthetic retained private comment")).toBe(true);
    expect(labeled(tree, "Comment text").props.editable).toBe(true);
    expect(labeled(tree, "Send comment").props.disabled).toBe(false);
    press(tree, "Load more comments");
    expect(f.query.fetchNextPage).toHaveBeenCalledOnce();
  });
});

describe("UI-02 profile editor generation and draft revision", () => {
  it("dismisses only the unchanged submitting editor and refreshes the account cache", async () => {
    const f = fixture();
    f.openProfile();
    f.saveProfile();
    expect(f.modal()?.props.saving).toBe(true);
    f.profileTask.resolve({});
    await drain();
    expect(f.modal()).toBeUndefined();
    expect(f.refetchProfile).toHaveBeenCalledOnce();
    expect(f.profileInvalidation).toHaveBeenCalledOnce();
  });
  it("preserves a newer draft typed after submission, independent of server DTO refresh", async () => {
    const f = fixture();
    f.openProfile();
    f.saveProfile();
    input(f.renderEditor(), "YOUR NAME", "New unsaved name");
    input(f.renderEditor(), "A LITTLE ABOUT YOU", "New unsaved bio");
    f.profileTask.resolve({});
    await drain();
    f.profileProps.profile = {
      id: 7,
      name: "Server saved A",
      handle: "synthetic",
      bio: "Server bio",
    };
    expect(f.modal()).toBeDefined();
    expect(labeled(f.renderEditor(), "YOUR NAME").props.value).toBe(
      "New unsaved name",
    );
    expect(labeled(f.renderEditor(), "A LITTLE ABOUT YOU").props.value).toBe(
      "New unsaved bio",
    );
    expect(f.modal()?.props.saving).toBe(false);
    expect(f.refetchProfile).toHaveBeenCalledOnce();
    expect(f.profileInvalidation).toHaveBeenCalledOnce();
  });
  it.each([true, false])(
    "preserves a close/reopened editor after old success (new typing: %s)",
    async (typing) => {
      const f = fixture();
      f.openProfile();
      const originalKey = f.modal()?.key;
      f.saveProfile();
      f.closeProfile();
      f.openProfile();
      expect(f.modal()?.key).not.toBe(originalKey);
      if (typing)
        input(f.renderEditor(), "YOUR NAME", "Reopened unsaved draft");
      f.profileTask.resolve({});
      await drain();
      expect(f.modal()).toBeDefined();
      expect(labeled(f.renderEditor(), "YOUR NAME").props.value).toBe(
        typing ? "Reopened unsaved draft" : "Synthetic",
      );
      expect(f.modal()?.props.saving).toBe(false);
      expect(f.refetchProfile).toHaveBeenCalledOnce();
      expect(f.profileInvalidation).toHaveBeenCalledOnce();
    },
  );
  it.each(["typing", "reopen"])(
    "does not present an old failure as the %s editor's error",
    async (scenario) => {
      const f = fixture();
      f.openProfile();
      f.saveProfile();
      if (scenario === "reopen") {
        f.closeProfile();
        f.openProfile();
      }
      input(f.renderEditor(), "YOUR NAME", "New draft");
      f.profileTask.reject(new Error("offline"));
      await drain();
      expect(f.modal()?.props.saveError).toBeNull();
      expect(f.modal()?.props.saving).toBe(false);
      expect(labeled(f.renderEditor(), "YOUR NAME").props.value).toBe(
        "New draft",
      );
      expect(f.refetchProfile).not.toHaveBeenCalled();
    },
  );
  it("retains the matching failed draft and allows retry while keeping single-flight", async () => {
    const f = fixture();
    f.openProfile();
    f.saveProfile();
    f.saveProfile();
    expect(f.profileMutation.mutateAsync).toHaveBeenCalledOnce();
    f.profileTask.reject(new Error("offline"));
    await drain();
    expect(f.modal()?.props.saveError).toContain(
      "couldn’t update your profile",
    );
    expect(f.modal()?.props.saving).toBe(false);
    f.profileMutation.mutateAsync.mockImplementationOnce(async () => ({}));
    f.saveProfile();
    await drain();
    expect(f.modal()).toBeUndefined();
    expect(f.profileMutation.mutateAsync).toHaveBeenCalledTimes(2);
  });
  it("captures the submitted revision before deferred authentication and rejects a superseded draft", () => {
    const f = fixture();
    let authorize!: () => void;
    f.requireAuth.mockImplementationOnce((work) => {
      authorize = work;
    });
    f.openProfile();
    f.saveProfile();
    input(f.renderEditor(), "YOUR NAME", "New draft before admission");
    authorize();
    expect(f.profileMutation.mutateAsync).not.toHaveBeenCalled();
  });
  it.each(["account replacement", "unmount"])(
    "suppresses stale profile completion after %s",
    async (scenario) => {
      const f = fixture();
      f.openProfile();
      f.saveProfile();
      if (scenario === "unmount") f.actions.unmount();
      else {
        Object.assign(f.profileProps, {
          accountId: 10,
          profile: { id: 10, name: "Other", handle: "other" },
          profileEditorScope: "own:10",
        });
        f.renderProfile();
      }
      f.profileTask.resolve({});
      await drain();
      expect(f.refetchProfile).not.toHaveBeenCalled();
      expect(f.profileInvalidation).not.toHaveBeenCalled();
      expect(f.notify).not.toHaveBeenCalled();
      expect(f.actions.lateWrites).toBe(0);
    },
  );
});
