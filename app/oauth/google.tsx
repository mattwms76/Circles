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
import { AUTH_CAPABILITY_PATTERN } from "../../shared/auth-lifecycle";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function GoogleCallbackScreen() {
  useLocale();
  const { user, completeNativeLogin, completeNativeLoginWithResult } =
    useCircles();
  const actor = useRef(user?.id ?? null);
  useEffect(() => {
    actor.current = user?.id ?? null;
  }, [user?.id]);
  const router = useRouter();
  const params = useLocalSearchParams<{ handoff?: string | string[] }>();
  const [status, setStatus] = useState<"pending" | "success" | "error">(
    "pending",
  );
  const [completed, setCompleted] = useState<{
    actorId: number;
    purpose: "sign_in" | "link";
  } | null>(null);
  useEffect(() => {
    if (completed && user?.id === completed.actorId)
      router.replace(
        completed.purpose === "link" ? "/account/security" : "/(tabs)",
      );
  }, [completed, user?.id, router]);
  useEffect(() => {
    let mounted = true;
    const boundary = {
      getActor: () => actor.current,
      isMounted: () => mounted,
    };
    async function finish() {
      try {
        const url =
          Platform.OS === "web"
            ? new URL(window.location.href)
            : new URL(
                (await Linking.getInitialURL()) ?? "circles://oauth/google",
              );
        if (!mounted) return;
        const flow = await readGoogleFlow(boundary);
        if (Platform.OS === "web") {
          const fragment = new URLSearchParams(url.hash.slice(1));
          // Remove the ephemeral proof from browser history before any navigation.
          window.history.replaceState(null, "", url.pathname);
          if (fragment.get("purpose") === "delete") {
            const proof = fragment.get("deletionProof");
            if (!flow || !proof || !AUTH_CAPABILITY_PATTERN.test(proof))
              throw new Error("Proof unavailable");
            await saveGoogleDeletionProof(flow, proof, boundary);
            if (!mounted || actor.current !== flow.actorId) return;
            setStatus("success");
            router.replace("/account/security");
            return;
          }
          if (fragment.get("success") !== "1")
            throw new Error("Sign-in unavailable");
          if (
            fragment.get("purpose") === "link" &&
            (!flow || flow.purpose !== "link")
          )
            throw new Error("Linking actor unavailable");
          // The server already established the host-only cookie. Query authority afresh.
          if (!mounted) return;
          await completeNativeLogin();
          if (!mounted) return;
          setStatus("success");
          if (fragment.get("purpose") === "link" && flow)
            setCompleted({ actorId: flow.actorId!, purpose: "link" });
          else if (mounted) router.replace("/(tabs)");
          return;
        }
        const handoff =
          typeof params.handoff === "string"
            ? params.handoff
            : url.searchParams.get("handoff");
        if (!flow || !handoff) throw new Error("Handoff unavailable");
        const result = await completeNativeGoogleAuth(handoff, flow, boundary);
        if (!mounted || !result) return;
        if (result.purpose === "delete") {
          await saveGoogleDeletionProof(flow, result.deletionProof, boundary);
          if (!mounted || actor.current !== flow.actorId) return;
          setStatus("success");
          router.replace("/account/security");
          return;
        }
        if (result.purpose === "sign_in") {
          if (actor.current !== flow.actorId) return;
          const confirmed = completeNativeLoginWithResult
            ? await completeNativeLoginWithResult()
            : { authenticated: await completeNativeLogin() };
          if (!mounted || !confirmed.authenticated)
            throw new Error("Session confirmation unavailable");
        } else if (actor.current !== flow.actorId) return;
        await clearGoogleFlowIfCurrent(flow);
        if (!mounted) return;
        setStatus("success");
        setCompleted({
          actorId: result.purpose === "sign_in" ? result.userId : flow.actorId!,
          purpose: result.purpose,
        });
      } catch {
        if (mounted) setStatus("error");
      }
    }
    void finish();
    return () => {
      mounted = false;
    };
  }, [
    completeNativeLogin,
    completeNativeLoginWithResult,
    params.handoff,
    router,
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
