const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const ts = require("typescript");
const React = require("react");
const jsx = require("react/jsx-runtime");
const root = process.cwd();
exports.runScenario = async function runScenario(mode, options = {}) {
  const hashes = {};
  const silentConsole = { log() {}, error() {}, warn() {} };
  const modules = {};
  const fakeTimers = { setTimeout: () => 1, clearTimeout() {} };
  let fetches = 0;
  const fetchImpl = async () => {
    fetches++;
    return new Response(JSON.stringify({ success: true }), {
      headers: { "content-type": "application/json" },
    });
  };
  function load(rel, overrides = {}) {
    const source = fs.readFileSync(path.join(root, rel), "utf8");
    hashes[rel] = crypto.createHash("sha256").update(source).digest("hex");
    const code = ts.transpileModule(source, {
      fileName: rel,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(
      code,
      {
        module,
        exports: module.exports,
        require(name) {
          if (name in overrides) return overrides[name];
          if (name in modules) return modules[name];
          // Split provider files sit one directory deeper than hooks/circles-context.tsx.
          if (name.startsWith("../../") && `../${name.slice(6)}` in modules) {
            return modules[`../${name.slice(6)}`];
          }
          throw new Error(`Unexpected import ${name} from ${rel}`);
        },
        console: silentConsole,
        Headers,
        Response,
        URLSearchParams,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        fetch: fetchImpl,
        ...fakeTimers,
      },
      { filename: rel, timeout: 3000 },
    );
    return module.exports;
  }
  function deferred() {
    let resolve;
    const promise = new Promise((done) => (resolve = done));
    return { promise, resolve };
  }
  const sameDeps = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const host = {
    slots: [],
    cursor: 0,
    dirty: false,
    effects: [],
    render() {
      for (let pass = 0; pass < 25; pass++) {
        this.cursor = 0;
        this.dirty = false;
        this.effects = [];
        // The provider is a thin shell: state hooks, then one presentational view.
        const shell = Provider({
          queryClient: qc,
          resetProtectedNavigation() {},
          children: "child",
        });
        this.tree = shell.type(shell.props);
        if (!this.dirty) {
          for (const commit of this.effects) commit();
          if (!this.dirty) return this.tree;
        }
      }
      throw new Error("Host did not converge");
    },
    stop() {
      for (const slot of this.slots) slot.cleanup?.();
    },
  };
  const hooks = {
    ...React,
    useState(initial) {
      let i = host.cursor++;
      if (!host.slots[i]) {
        // As in React, the setter identity is stable across renders.
        host.slots[i] = {
          value: typeof initial === "function" ? initial() : initial,
          set: (next) => {
            const prior = host.slots[i].value;
            const value = typeof next === "function" ? next(prior) : next;
            if (!Object.is(prior, value)) {
              host.slots[i].value = value;
              host.dirty = true;
            }
          },
        };
      }
      return [host.slots[i].value, host.slots[i].set];
    },
    useRef(initial) {
      const i = host.cursor++;
      if (!host.slots[i]) host.slots[i] = { current: initial };
      return host.slots[i];
    },
    useMemo(work, deps) {
      let i = host.cursor++;
      if (!host.slots[i] || !sameDeps(host.slots[i].deps, deps))
        host.slots[i] = { value: work(), deps };
      return host.slots[i].value;
    },
    useCallback(work, deps) {
      return hooks.useMemo(() => work, deps);
    },
    useEffect(work, deps) {
      let i = host.cursor++;
      let old = host.slots[i];
      if (!old || !sameDeps(old.deps, deps))
        host.effects.push(() => {
          old?.cleanup?.();
          host.slots[i] = { deps, cleanup: work() || undefined };
        });
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;
  modules.react = hooks;
  modules["react/jsx-runtime"] = jsx;
  // Copy comes from the real translation layer, passed in by the test.
  if (options.i18n) {
    modules["./i18n"] = options.i18n;
    modules["../lib/i18n"] = options.i18n;
    modules["@/lib/i18n"] = options.i18n;
  }
  modules["react-native"] = {
    Platform: { OS: "android" },
    KeyboardAvoidingView: "KeyboardAvoidingView",
    Modal: "Modal",
    ScrollView: "ScrollView",
    View: "View",
  };
  modules["react-native-safe-area-context"] = {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  };
  modules["expo-router"] = {
    usePathname: () => "/",
    useRouter: () => ({ push() {} }),
  };
  modules["@/components/circles-ui"] = {
    Heading: "Heading",
    Button: "Button",
    C: {},
    IconButton: "IconButton",
    Logo: "Logo",
    T: "T",
  };
  // The sign-in modal reads spacing and type tokens; values are irrelevant here.
  modules["../lib/ui-scales"] = { SPACE: {}, TYPE: {} };
  modules["@/components/email-auth-form"] = { EmailAuthForm: "EmailAuthForm" };
  modules["@/components/status-message"] = { StatusMessage: "StatusMessage" };
  modules["../status-message"] = modules["@/components/status-message"];
  const proof = `h.${btoa(JSON.stringify({ tokenUse: "logout-only" }))}.s`;
  const values = new Map([
    ["session", `h.${btoa(JSON.stringify({ logoutCredential: proof }))}.s`],
    ["userinfo", "synthetic user"],
  ]);
  modules["expo-secure-store"] = {
    getItemAsync: async (key) => values.get(key) ?? null,
    setItemAsync: async (key, value) => {
      values.set(key, value);
    },
    deleteItemAsync: async (key) => {
      values.delete(key);
    },
  };
  modules["@/constants/oauth"] = {
    SESSION_TOKEN_KEY: "session",
    USER_INFO_KEY: "userinfo",
    getApiRequestUrl: (p) => `https://api.synthetic.invalid${p}`,
  };
  const recovery = load("lib/logout-recovery.ts");
  modules["./logout-recovery"] = recovery;
  modules["../logout-recovery"] = recovery;
  const admission = load("lib/credential-admission.ts");
  modules["../credential-admission"] = admission;
  modules["../lib/credential-admission"] = admission;
  const Auth = load("lib/_core/auth.ts");
  modules["@/lib/_core/auth"] = Auth;
  modules["./auth"] = Auth;
  modules["../shared/email-auth-contract"] = load(
    "shared/email-auth-contract.ts",
  );
  const emailRecovery = load("lib/email-auth-recovery.ts");
  modules["../email-auth-recovery"] = emailRecovery;
  modules["../lib/email-auth-recovery"] = emailRecovery;
  const Api = load("lib/_core/api.ts");
  modules["@/lib/_core/api"] = Api;
  modules["./api"] = Api;
  const sharedGuards = load("shared/guards.ts");
  modules["../shared/guards"] = sharedGuards;
  modules["@/shared/guards"] = sharedGuards;
  modules["../shared/write-operations"] = load("shared/write-operations.ts");
  const textOutbox = load("lib/text-outbox.ts");
  modules["./text-outbox"] = textOutbox;
  modules["../lib/text-outbox"] = textOutbox;
  const offlineDrafts = load("lib/offline-draft-outbox.ts");
  modules["./offline-draft-outbox"] = offlineDrafts;
  modules["../lib/offline-draft-outbox"] = offlineDrafts;
  modules["../../lib/offline-draft-outbox"] = offlineDrafts;
  const offlineCache = load("lib/offline-query-cache.ts");
  modules["./offline-query-cache"] = offlineCache;
  modules["../lib/offline-query-cache"] = offlineCache;
  modules["../../lib/offline-query-cache"] = offlineCache;
  const googleFence = load("lib/google-auth-fence.ts");
  modules["./google-auth-fence"] = googleFence;
  modules["./text-outbox-copy"] = load("lib/text-outbox-copy.ts");
  const clientSession = load("lib/client-session.ts");
  modules["@/lib/client-session"] = clientSession;
  const transitions = load("hooks/native-login-transition.ts");
  modules["@/hooks/native-login-transition"] = transitions;
  const cacheAdmission = load("lib/session-cache-admission.ts");
  modules["../lib/session-cache-admission"] = cacheAdmission;
  const actors = load("lib/actor-boundary.ts");
  modules["../lib/actor-boundary"] = actors;
  modules["@/lib/email-auth-client"] = {
    cancelAndDrainEmailAuthRequests: async () => {},
  };
  modules["../lib/auth-layout"] = { rootFeedbackNoticeBottom: () => 0 };
  modules["../lib/auth-protected-action"] = {
    resolveProtectedActionRequest: () => ({ kind: "run" }),
  };
  modules["@/lib/feed-ui-helpers"] = {
    resolveAuthGateState: (state) =>
      state.hasUser ? "authenticated" : "guest",
  };
  modules["./circles-context-core"] = {
    CirclesContext: React.createContext(null),
  };
  const lateCache = deferred();
  let cacheCalls = 0;
  modules["@/lib/media-cache"] = {
    clearPrivateImageCaches: () => {
      cacheCalls++;
      return cacheCalls === 1
        ? lateCache.promise
        : cacheCalls === 2 && mode === "purge-failure"
          ? Promise.reject(Error("synthetic purge failure"))
          : Promise.resolve();
    },
  };
  const authQuery = {
    data: { id: 7 },
    isLoading: false,
    isError: false,
    refetch: async () => ({ data: authQuery.data }),
  };
  modules["../../hooks/use-scoped-ui-operation"] = {
    useScopedUiOperation: () => ({
      capture: () => null,
      isCurrent: () => false,
    }),
  };
  modules["../../lib/invite-intent"] = { invitationAuthReturnPath: () => null };
  modules["../../lib/google-auth-client"] = {
    cancelAndDrainGoogleAuth: async () => undefined,
  };
  modules["../google-auth-control"] = {
    GoogleAuthControl: "GoogleAuthControl",
  };
  modules["../../lib/profile-feature-copy"] = { featureText: (text) => text };
  modules["../../lib/i18n/use-locale"] = { useLocale: () => "en" };
  modules["../../lib/design-d1-copy"] = {
    d1Copy: (key) => key,
  };
  modules["../../shared/locale"] = { productionLocale: () => "en" };
  const utils = { auth: { me: { invalidate: async () => {} } } };
  modules["@/lib/trpc"] = {
    trpc: {
      auth: { me: { useQuery: () => authQuery } },
      useUtils: () => utils,
    },
  };
  modules["../lib/push-registration"] = {
    registerForPushNotifications: async () => null,
    unregisterForPushNotifications: async () => true,
    subscribeToPushResponses: () => () => {},
  };
  modules["../lib/realtime-client"] = {
    connectRealtime: () => ({ close: () => {} }),
  };
  modules["../lib/chat-realtime-scope"] = {
    currentChatRealtimeScope: () => null,
  };
  // The harness observes actual provider/credential cleanup, not these new UI
  // continuations. Keep their host boundaries explicit; composed render tests
  // separately load the real coordinators and actor-keyed descendant eviction.
  modules["../account-deletion-continuation"] = {
    AccountDeletionContinuationProvider: ({ children }) => children,
  };
  modules["../google-callback-coordinator"] = {
    GoogleCallbackContinuationProvider: ({ children }) => children,
  };
  modules["../hooks/text-outbox-context"] = {
    TextOutboxProvider: ({ children }) => children,
  };
  modules["../../hooks/text-outbox-context"] =
    modules["../hooks/text-outbox-context"];
  modules["../lib/live-chat-refresh"] = {
    activeChatConversationId: () => null,
    shouldRefreshActiveChatThread: () => false,
  };
  modules["../lib/live-chat-realtime-apply"] = {
    applyHealthyRealtimeEvent: async () => {},
    invalidateForRealtimeEvent: () => {},
  };
  modules["../../lib/live-chat-realtime-apply"] =
    modules["../lib/live-chat-realtime-apply"];
  modules["../lib/live-realtime-apply"] = {
    applyLiveRealtimeEvent: () => false,
  };
  const qc = {
    cancelQueries: async () => {},
    clear() {},
    removeQueries() {},
    getMutationCache: () => ({ clear() {} }),
  };
  modules["../circles-context-core"] = modules["./circles-context-core"];
  modules["../../hooks/circles-context-core"] =
    modules["./circles-context-core"];
  // The provider is split into state hooks and views; load them in dependency order.
  function loadProvider() {
    const files = [
      ["hooks/circles-provider/shared.ts", "./shared"],
      ["hooks/circles-provider/use-circles-state.ts", "./use-circles-state"],
      [
        "hooks/circles-provider/use-circles-environment.ts",
        "./use-circles-environment",
      ],
      [
        "hooks/circles-provider/use-circles-logout-recovery.ts",
        "./use-circles-logout-recovery",
      ],
      [
        "hooks/circles-provider/use-circles-session.ts",
        "./use-circles-session",
      ],
      [
        "hooks/circles-provider/use-circles-notices.ts",
        "./use-circles-notices",
      ],
      ["hooks/circles-provider/use-circles-live.ts", "./use-circles-live"],
      [
        "hooks/circles-provider/use-circles-actor-boundary.ts",
        "./use-circles-actor-boundary",
      ],
      ["hooks/circles-provider/use-circles-logout.ts", "./use-circles-logout"],
      [
        "hooks/circles-provider/use-circles-account-actions.ts",
        "./use-circles-account-actions",
      ],
      [
        "hooks/circles-provider/use-circles-auth-gate.ts",
        "./use-circles-auth-gate",
      ],
      [
        "hooks/circles-provider/use-circles-provider.ts",
        "./circles-provider/use-circles-provider",
      ],
      [
        "components/circles-provider/circles-notice-overlay.tsx",
        "./circles-notice-overlay",
      ],
      [
        "components/circles-provider/secure-sign-out-recovery-modal.tsx",
        "./secure-sign-out-recovery-modal",
      ],
      [
        "components/circles-provider/circles-login-modal.tsx",
        "./circles-login-modal",
      ],
      [
        "components/circles-provider/circles-provider-view.tsx",
        "../components/circles-provider/circles-provider-view",
      ],
    ];
    for (const [rel, specifier] of files) modules[specifier] = load(rel);
    modules["../../hooks/circles-provider/shared"] = modules["./shared"];
    return load("hooks/circles-context.tsx").CirclesProvider;
  }
  let Provider = loadProvider();
  async function drain() {
    for (let i = 0; i < 80; i++) await Promise.resolve();
  }
  try {
    await Auth.initializeCredentialAdmission();
    host.render();
    await drain();
    host.render();
    assert.equal(host.tree.props.value.user.id, 7);
    // Start the actual actor cleanup before logout, so it remains pending across
    // a new logout generation; auth.me stays explicitly guest thereafter.
    authQuery.data = null;
    host.render();
    await drain();
    assert.equal(cacheCalls, 1);
    if (mode === "replacement-failure") {
      lateCache.resolve(
        Promise.reject(Error("synthetic current replacement failure")),
      );
      await drain();
      host.render();
      await drain();
      assert.equal(admission.credentialAdmission.getSnapshot().admitted, false);
      assert.equal(values.get("circles.sec27.incomplete-logout"), "v1");
      assert.ok(values.get("session"));
    }
    const logout = host.tree.props.value.logout();
    host.render();
    await drain();
    host.render();
    if (mode === "purge-failure") {
      await assert.rejects(logout);
    } else {
      await logout;
    }
    host.render();
    await drain();
    host.render();
    const generation = admission.credentialAdmission.getSnapshot().generation;
    if (mode !== "replacement-failure") {
      lateCache.resolve(
        Promise.reject(Error("synthetic old actor cleanup failure")),
      );
      await drain();
      host.render();
      await drain();
      host.render();
    }
    assert.equal(
      admission.credentialAdmission.getSnapshot().generation,
      generation,
    );
    assert.equal(
      admission.credentialAdmission.getSnapshot().admitted,
      mode !== "purge-failure",
    );
    if (mode === "purge-failure") {
      assert.deepEqual(
        JSON.parse(values.get("circles.sec27.incomplete-logout")),
        { version: 2, credential: null, remoteConfirmed: true },
      );
    } else {
      assert.equal(values.size, 0);
    }
    assert.equal(fetches, 1);
    host.stop();
    host.slots = [];
    // Fresh module/controller/provider process state over surviving protected store.
    const restartedAdmission = load("lib/credential-admission.ts");
    modules["../credential-admission"] = restartedAdmission;
    modules["../lib/credential-admission"] = restartedAdmission;
    const restartedAuth = load("lib/_core/auth.ts");
    modules["@/lib/_core/auth"] = restartedAuth;
    modules["./auth"] = restartedAuth;
    const restartedApi = load("lib/_core/api.ts");
    modules["@/lib/_core/api"] = restartedApi;
    modules["./api"] = restartedApi;
    await restartedAuth.initializeCredentialAdmission();
    // Reload the provider against the fresh authority controller as on restart.
    Provider = loadProvider();
    host.render();
    await drain();
    host.render();
    if (mode === "purge-failure") {
      await host.tree.props.value.logout();
      host.render();
      await drain();
      host.render();
      assert.equal(
        fetches,
        1,
        "received receipt owns restart retry without another remote call",
      );
    }
    assert.equal(
      restartedAdmission.credentialAdmission.getSnapshot().admitted,
      true,
    );
    assert.equal(values.size, 0);
    await restartedAuth.setSessionToken("replacement-ordinary-bearer");
    assert.equal(
      await restartedAuth.getSessionToken(),
      "replacement-ordinary-bearer",
    );
    return {
      cacheCalls,
      remoteRequests: fetches,
      orphanedBarrier: false,
      sourceHashes: hashes,
    };
  } finally {
    host.stop();
  }
};
