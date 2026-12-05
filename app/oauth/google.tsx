import { ScreenMetadata } from "@/components/screen-metadata";
import { Button, C } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import {
  clearGoogleFlowIfCurrent,
  completeNativeGoogleAuth,
  readGoogleFlow,
  saveGoogleDeletionProof,
} from "@/lib/google-auth-client";
import { takeInviteAuthReturn } from "../../lib/invite-intent";
import {
  saveGoogleCallbackReturn,
  takeGoogleCallbackReturn,
} from "../../lib/google-callback-return";
import { credentialAdmission } from "../../lib/credential-admission";
import { trpc } from "../../lib/trpc";
import { AUTH_CAPABILITY_PATTERN } from "../../shared/auth-lifecycle";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function GoogleCallbackScreen() {
  useLocale();
  const { user, completeNativeLoginWithResult } = useCircles();
  const actor = useRef(user?.id ?? null);
  useLayoutEffect(() => {
    actor.current = user?.id ?? null;
  }, [user?.id]);
  const utils = trpc.useUtils();
  const router = useRouter();
  const params = useLocalSearchParams<{ handoff?: string | string[] }>();
  const [webFragment] = useState(() =>
    Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.hash.slice(1)
      : "",
  );
  const [status, setStatus] = useState<"pending" | "success" | "error">(
    "pending",
  );
  useEffect(() => {
    let mounted = true;
    const boundary = {
      getActor: () => actor.current,
      isMounted: () => mounted,
    };
    async function finish() {
      if (Platform.OS === "web" && typeof window !== "undefined")
        window.history.replaceState(null, "", window.location.pathname);
      try {
        const resumed = await takeGoogleCallbackReturn(
          actor.current,
          () => mounted,
        );
        if (!mounted) return;
        if (resumed) {
          router.replace(resumed as Href);
          return;
        }
        const flow = await readGoogleFlow(boundary);
        if (!mounted || !flow) throw new Error("Initiating flow unavailable");
        const current = () =>
          mounted &&
          actor.current === flow.actorId &&
          credentialAdmission.isGenerationAdmitted(flow.credentialGeneration);
        let purpose: "sign_in" | "link" | "delete";
        let confirmedActor: number | null = null;
        if (Platform.OS === "web") {
          const fragment = new URLSearchParams(webFragment);
          const returnedPurpose = fragment.get("purpose");
          if (
            returnedPurpose !== flow.purpose ||
            [...fragment.keys()].some(
              (key) => fragment.getAll(key).length !== 1,
            )
          )
            throw new Error("Callback purpose unavailable");
          purpose = flow.purpose;
          if (purpose === "delete") {
            const proof = fragment.get("deletionProof");
            if (!proof || !AUTH_CAPABILITY_PATTERN.test(proof) || !current())
              throw new Error("Proof unavailable");
            await saveGoogleDeletionProof(flow, proof, boundary);
            if (current()) router.replace("/account/security");
            return;
          }
          if (fragment.get("success") !== "1" || !current())
            throw new Error("Callback unavailable");
          const authoritative = await utils.client.auth.me.query();
          if (
            !current() ||
            !authoritative ||
            !Number.isSafeInteger(authoritative.id)
          )
            throw new Error("Circles session unavailable");
          confirmedActor = authoritative.id;
          if (purpose === "link" && confirmedActor !== flow.actorId)
            throw new Error("Linking actor changed");
        } else {
          const handoff =
            typeof params.handoff === "string" ? params.handoff : null;
          if (!handoff || !AUTH_CAPABILITY_PATTERN.test(handoff) || !current())
            throw new Error("Exact native handoff unavailable");
          const result = await completeNativeGoogleAuth(
            handoff,
            flow,
            boundary,
          );
          if (!current() || !result) return;
          purpose = result.purpose;
          if (result.purpose === "delete") {
            await saveGoogleDeletionProof(flow, result.deletionProof, boundary);
            if (current()) router.replace("/account/security");
            return;
          }
          confirmedActor =
            result.purpose === "sign_in" ? result.userId : flow.actorId;
        }
        if (!current() || !confirmedActor) return;
        const invitation = await takeInviteAuthReturn(flow, current);
        if (!current()) return;
        const destination =
          purpose === "link" ? "/account/security" : (invitation ?? "/(tabs)");
        if (purpose === "link") {
          await clearGoogleFlowIfCurrent(flow);
          if (current()) {
            setStatus("success");
            router.replace(destination as Href);
          }
          return;
        }
        // Navigation-only record survives the provider's keyed actor remount;
        // it grants no session and can be consumed only by this validated actor.
        await saveGoogleCallbackReturn(
          confirmedActor,
          destination,
          flow.credentialGeneration,
          current,
        );
        if (!current()) return;
        const confirmed = await completeNativeLoginWithResult();
        if (!mounted) return;
        if (!confirmed.authenticated)
          throw new Error("Session confirmation unavailable");
        await clearGoogleFlowIfCurrent(flow);
        if (!mounted) return;
        setStatus("success");
        const final = await takeGoogleCallbackReturn(
          actor.current,
          () => mounted,
        );
        if (mounted && final) router.replace(final as Href);
      } catch {
        if (mounted) setStatus("error");
      }
    }
    void finish();
    return () => {
      mounted = false;
    };
  }, [
    completeNativeLoginWithResult,
    params.handoff,
    router,
    utils.client.auth.me,
    webFragment,
  ]);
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
            onPress={() => router.replace("/")}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
