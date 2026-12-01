import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { usePathname } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import {
  ACCOUNT_SUSPENDED_MESSAGE,
  AGE_BAND_LABELS,
  assessDateOfBirth,
  UNDER_MINIMUM_AGE_MESSAGE,
} from "../shared/age";
import { Button, C, Heading, Input, Loading, T } from "./circles-ui";
import { AccountDataControls } from "./account-data-controls";
import { useAgeStepScreenData } from "../hooks/server/use-age-step-screen-data";
import { useAgeGateData } from "../hooks/server/use-age-gate-data";

/**
 * Mandatory age step. Signed-in people without a confirmed date of birth (new sign-ups and
 * existing accounts alike) see only this screen; the server refuses every social procedure until
 * it is done, so this gate is the user-facing half of that rule, not the enforcement.
 */
/**
 * Routes a signed-out person still needs: finishing a sign-in redirect and the email account
 * links (confirm, reset). Everything else is signed-in only (Phase 1): the server refuses every
 * people, post, circle, live and media read without a session.
 */
export function isSignedOutRoute(pathname: string): boolean {
  return pathname.startsWith("/oauth") || pathname.startsWith("/account");
}

export function AgeGate({ children }: { children: React.ReactNode }) {
  const { user, authState, showLogin } = useCircles();
  const pathname = usePathname();
  const signedIn = authState === "authenticated" && !!user;
  const { status } = useAgeGateData({ signedIn });
  if (authState === "guest" && !isSignedOutRoute(pathname)) {
    return <SignInRequiredScreen onSignIn={showLogin} />;
  }
  if (!signedIn) return <>{children}</>;
  if (status.isLoading) return <Loading />;
  if (status.data?.state === "accepted") return <>{children}</>;
  if (status.data?.state === "refused") return <AgeRefusedScreen />;
  if (status.data?.state === "suspended") return <SuspendedScreen />;
  if (status.data?.state === "pending_verification")
    return <AgePendingScreen />;
  if (status.data?.state === "required")
    return <AgeStepScreen onDone={() => void status.refetch()} />;
  if (status.error || !status.data) {
    return (
      <AgeShell title="We couldn't check your account">
        <Button title="Try again" onPress={() => void status.refetch()} />
      </AgeShell>
    );
  }
  return (
    <AgeShell title="We couldn't check your account">
      <Button title="Try again" onPress={() => void status.refetch()} />
    </AgeShell>
  );
}

function AgeShell({
  title,
  children,
  accountData = true,
}: {
  title: string;
  children?: React.ReactNode;
  /** Download / delete controls: only for signed-in people. */
  accountData?: boolean;
}) {
  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: 24,
        gap: 16,
        backgroundColor: C.bg,
      }}
    >
      <View
        style={{ maxWidth: 440, width: "100%", alignSelf: "center", gap: 16 }}
      >
        <Heading>{title}</Heading>
        {children}
        {accountData ? <AccountDataControls /> : null}
      </View>
    </ScrollView>
  );
}

function SignInRequiredScreen({ onSignIn }: { onSignIn: () => void }) {
  return (
    <AgeShell title="Sign in to Circles" accountData={false}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        Circles is only open to signed-in members, so nobody can browse people,
        posts or live video without an account.
      </T>
      <Button title="Sign in" onPress={onSignIn} />
    </AgeShell>
  );
}

function AgeRefusedScreen() {
  return (
    <AgeShell title="Circles isn't available yet">
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {UNDER_MINIMUM_AGE_MESSAGE}
      </T>
    </AgeShell>
  );
}

function SuspendedScreen() {
  return (
    <AgeShell title="Account suspended">
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {ACCOUNT_SUSPENDED_MESSAGE}
      </T>
    </AgeShell>
  );
}

function AgePendingScreen() {
  return (
    <AgeShell title="Checking your age">
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        We’re confirming your age. You’ll be able to use Circles once that’s
        done.
      </T>
    </AgeShell>
  );
}

function AgeStepScreen({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const { confirm } = useAgeStepScreenData({ onDone, setMessage });
  const preview = value.length === 10 ? assessDateOfBirth(value) : null;

  function submit() {
    const assessment = assessDateOfBirth(value);
    if (assessment.kind === "invalid") {
      setMessage(assessment.reason);
      return;
    }
    setMessage(null);
    confirm.mutate({ dateOfBirth: value.trim() });
  }

  return (
    <AgeShell title="What's your date of birth?">
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        Circles has a Teen Space for 16 and 17 year olds and an Adult Space for
        18 and over. They never mix. You can’t change this later, so please
        enter it correctly. It’s kept private and never shown on your profile.
      </T>
      <Input
        label="Date of birth (YYYY-MM-DD)"
        value={value}
        onChangeText={setValue}
        placeholder="2008-05-21"
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="numeric"
        maxLength={10}
      />
      {preview?.kind === "band" ? (
        <T style={{ color: C.secondary }}>
          You’ll join {AGE_BAND_LABELS[preview.band]}.
        </T>
      ) : null}
      {message ? <T style={{ color: C.warning }}>{message}</T> : null}
      <Button
        title="Continue"
        onPress={submit}
        loading={confirm.isPending}
        disabled={confirm.isPending || value.trim().length !== 10}
      />
    </AgeShell>
  );
}
