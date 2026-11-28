import { useCallback } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import { Button, C, T } from "@/components/circles-ui";
import { EmailAuthForm } from "@/components/email-auth-form";
import { useCircles } from "@/hooks/circles-context";
import {
  completeCurrentAuthOperation,
  type CurrentAuthOperation,
} from "../../lib/auth-operation";

export default function AccountEmailScreen() {
  const router = useRouter();
  const { authState, completeNativeLogin, refresh, user } = useCircles();
  const returnToProfile = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    // The actual tab route is /profile, rather than its filesystem group path.
    router.replace("/profile");
  }, [router]);

  const confirmConnection = useCallback(
    async (operation: CurrentAuthOperation) =>
      completeCurrentAuthOperation(
        operation,
        completeNativeLogin,
        returnToProfile,
      ),
    [completeNativeLogin, returnToProfile],
  );

  if (authState === "checking") {
    return (
      <AppShell scroll={false} sidebar={false}>
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={{ flex: 1, width: "100%" }}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View
            accessibilityLiveRegion="polite"
            style={{ alignItems: "center", gap: 12 }}
          >
            <ActivityIndicator color={C.coral} />
            <T style={{ color: C.muted }}>Checking your Circles sign-in…</T>
          </View>
        </ScrollView>
      </AppShell>
    );
  }

  if (authState === "error") {
    return (
      <AppShell scroll={false} sidebar={false}>
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={{ flex: 1, width: "100%" }}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View style={{ alignItems: "center", gap: 14 }}>
            <T
              accessibilityRole="header"
              style={{ fontSize: 23, fontWeight: "800", textAlign: "center" }}
            >
              We couldn’t confirm your sign-in
            </T>
            <T style={{ color: C.secondary, textAlign: "center" }}>
              Check your connection, then try again before adding an email
              sign-in method.
            </T>
            <Button title="Try again" onPress={refresh} />
            <Button
              title="Back to profile"
              secondary
              onPress={returnToProfile}
            />
          </View>
        </ScrollView>
      </AppShell>
    );
  }

  if (authState !== "authenticated" || !user) {
    return (
      <AppShell scroll={false} sidebar={false}>
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={{ flex: 1, width: "100%" }}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View style={{ alignItems: "center", gap: 14 }}>
            <T
              accessibilityRole="header"
              style={{ fontSize: 23, fontWeight: "800", textAlign: "center" }}
            >
              Sign in required
            </T>
            <T style={{ color: C.secondary, textAlign: "center" }}>
              Sign in with email. Accounts created before email sign-in need an
              operator to attach an email before they can return.
            </T>
            <Button
              title="Back to sign in"
              accessibilityLabel="Back to sign in"
              onPress={() => router.replace("/")}
            />
            <Button
              title="Back to profile"
              secondary
              onPress={returnToProfile}
            />
          </View>
        </ScrollView>
      </AppShell>
    );
  }

  return (
    <AppShell scroll={false} sidebar={false}>
      <EmailAuthForm
        key={`connect:${user.id}`}
        mode="connect"
        onAuthenticated={confirmConnection}
        onClose={returnToProfile}
      />
    </AppShell>
  );
}
