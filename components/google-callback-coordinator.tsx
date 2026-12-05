import { ScreenMetadata } from "./screen-metadata";
import { Button, C } from "./circles-ui";
import { StatusMessage } from "./status-message";
import { useCircles } from "../hooks/circles-context";
import {
  clearGoogleFlowIfCurrent,
  completeNativeGoogleAuth,
  readGoogleCallbackFlow,
  saveGoogleDeletionProof,
  cancelAndDrainGoogleAuth,
} from "../lib/google-auth-client";
import { takeInviteAuthReturn } from "../lib/invite-intent";
import { credentialAdmission } from "../lib/credential-admission";
import { trpc } from "../lib/trpc";
import { AUTH_CAPABILITY_PATTERN } from "../shared/auth-lifecycle";
import {
  useGlobalSearchParams,
  usePathname,
  useRouter,
  type Href,
} from "expo-router";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";

type CallbackStatus = "pending" | "success" | "error";
const CallbackContext = createContext<CallbackStatus>("pending");

/** The navigator stays mounted. Only this bounded, headless continuation lives
 * outside actor-keyed scenes; the route renders its shared non-secret status. */
export function GoogleCallbackContinuationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [status, setStatus] = useState<CallbackStatus>("pending");
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setStatus("pending");
  }
  return (
    <CallbackContext.Provider value={status}>
      {children}
      {pathname === "/oauth/google" && (
        <GoogleCallbackCoordinator setStatus={setStatus} />
      )}
    </CallbackContext.Provider>
  );
}
function GoogleCallbackCoordinator({
  setStatus,
}: {
  setStatus: (status: CallbackStatus) => void;
}) {
  const { user, authState, completeNativeLoginWithResult } = useCircles();
  const actor = useRef(user?.id ?? null);
  const auth = useRef(authState);
  const observedActors = useRef(new Set<number>());
  const expired = useRef(false);
  const [initialAuthSettled, setInitialAuthSettled] = useState(
    authState !== "checking",
  );
  if (!initialAuthSettled && authState !== "checking")
    setInitialAuthSettled(true);
  useLayoutEffect(() => {
    actor.current = user?.id ?? null;
    auth.current = authState;
    if (user?.id && observedActors.current.size < 3)
      observedActors.current.add(user.id);
  }, [user?.id, authState]);
  const utils = trpc.useUtils();
  const router = useRouter();
  // The stable host is above the navigator's local route context.
  const params = useGlobalSearchParams<{ handoff?: string | string[] }>();
  const [webFragment] = useState(() =>
    Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.hash.slice(1)
      : "",
  );
  const started = useRef(false);
  useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined")
      window.history.replaceState(null, "", window.location.pathname);
  }, []);
  useEffect(() => {
    expired.current = false;
    const timer = setTimeout(() => {
      expired.current = true;
      setStatus("error");
    }, 120_000);
    return () => {
      expired.current = true;
      clearTimeout(timer);
    };
  }, [setStatus]);
  useEffect(() => {
    // Link/delete cold starts must await actual initial account authority. The
    // stable coordinator retains the stripped payload; checking never means guest.
    if (!initialAuthSettled || started.current) return;
    started.current = true;
    let mounted = true;
    async function finish() {
      try {
        if (auth.current === "error")
          throw new Error("Account authority unavailable");
        const flow = await readGoogleCallbackFlow(
          () => mounted && !expired.current,
        );
        if (!mounted || !flow) throw new Error("Initiating flow unavailable");
        let expectedActor: number | null = flow.actorId;
        const current = () =>
          mounted &&
          !expired.current &&
          flow.expiresAt > Date.now() &&
          credentialAdmission.isGenerationAdmitted(flow.credentialGeneration) &&
          [...observedActors.current].every(
            (id) => id === flow.actorId || id === expectedActor,
          ) &&
          (actor.current === flow.actorId ||
            (flow.purpose === "sign_in" &&
              expectedActor !== null &&
              actor.current === expectedActor));
        const boundary = { getActor: () => flow.actorId, isMounted: current };
        let purpose = flow.purpose;
        let confirmedActor: number | null = null;
        if (Platform.OS === "web") {
          const fragment = new URLSearchParams(webFragment);
          const returnedActor = Number(fragment.get("actorId"));
          if (
            fragment.get("purpose") !== flow.purpose ||
            !flow.returnState ||
            fragment.get("state") !== flow.returnState ||
            !Number.isSafeInteger(returnedActor) ||
            returnedActor < 1 ||
            [...fragment.keys()].some(
              (key) => fragment.getAll(key).length !== 1,
            )
          )
            throw new Error("Callback affinity unavailable");
          expectedActor = returnedActor;
          if (purpose !== "sign_in" && expectedActor !== flow.actorId)
            throw new Error("Account affinity changed");
          if (!current()) throw new Error("Callback actor changed");
          const authoritative = await utils.client.auth.me.query();
          if (!current() || authoritative?.id !== expectedActor)
            throw new Error("Circles session unavailable");
          confirmedActor = authoritative.id;
          if (purpose === "delete") {
            const proof = fragment.get("deletionProof");
            if (!proof || !AUTH_CAPABILITY_PATTERN.test(proof))
              throw new Error("Proof unavailable");
            await saveGoogleDeletionProof(flow, proof, boundary);
            if (current()) router.replace("/account/security");
            return;
          }
          if (fragment.get("success") !== "1")
            throw new Error("Callback unavailable");
        } else {
          const handoff =
            typeof params.handoff === "string" ? params.handoff : null;
          if (!handoff || !AUTH_CAPABILITY_PATTERN.test(handoff) || !current())
            throw new Error("Exact native handoff unavailable");
          const result = await completeNativeGoogleAuth(
            handoff,
            flow,
            boundary,
            (id) => {
              expectedActor = id;
            },
          );
          if (!current() || !result)
            throw new Error("Native continuation unavailable");
          purpose = result.purpose;
          if (result.purpose === "delete") {
            await saveGoogleDeletionProof(flow, result.deletionProof, boundary);
            if (current()) router.replace("/account/security");
            return;
          }
          expectedActor =
            result.purpose === "sign_in" ? result.userId : flow.actorId;
          confirmedActor = expectedActor;
        }
        if (!current() || !confirmedActor)
          throw new Error("Callback actor unavailable");
        const invitation = await takeInviteAuthReturn(flow, current);
        if (!current()) return;
        const destination =
          purpose === "link" ? "/account/security" : (invitation ?? "/(tabs)");
        if (purpose === "sign_in") {
          const confirmed = await completeNativeLoginWithResult({
            expectedActor: confirmedActor,
            credentialGeneration: flow.credentialGeneration,
          });
          if (!current()) return;
          if (!confirmed.authenticated)
            throw new Error("Session confirmation unavailable");
          // Recheck actual authority, not just the completion's boolean.
          const finalActor = await utils.client.auth.me.query();
          if (!current() || finalActor?.id !== confirmedActor)
            throw new Error("Confirmed actor changed");
        }
        await clearGoogleFlowIfCurrent(flow);
        if (!current()) return;
        setStatus("success");
        router.replace(destination as Href);
      } catch {
        if (mounted) setStatus("error");
      }
    }
    void finish();
    return () => {
      mounted = false;
      started.current = false;
    };
  }, [
    initialAuthSettled,
    completeNativeLoginWithResult,
    params.handoff,
    router,
    utils.client.auth.me,
    webFragment,
    setStatus,
  ]);
  return null;
}

export function GoogleCallbackScreen() {
  useLocale();
  const status = useContext(CallbackContext);
  const router = useRouter();
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: C.bg }}
      edges={["top", "bottom", "left", "right"]}
    >
      <ScreenMetadata title={t("auth.secureSignIn")} />
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          gap: 16,
        }}
      >
        {status === "pending" && <ActivityIndicator color={C.coral} />}
        <StatusMessage
          tone={
            status === "error"
              ? "error"
              : status === "success"
                ? "success"
                : undefined
          }
          message={t(
            status === "error"
              ? "auth.weCouldntCompleteThatSignIn"
              : status === "success"
                ? "auth.signedInOpeningYourCircles"
                : "auth.completingSecureSignIn",
          )}
        />
        {status === "error" && (
          <Button
            title={t("auth.backToCircles")}
            onPress={() => {
              void cancelAndDrainGoogleAuth()
                .then(() => router.replace("/"))
                .catch(() => undefined);
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
