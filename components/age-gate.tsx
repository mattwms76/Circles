import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { usePathname } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { assessDateOfBirth } from "../shared/age";
import { Button, C, Heading, Input, Loading, T } from "./circles-ui";
import { StatusMessage } from "./status-message";
import { TYPE } from "../lib/ui-scales";
import { AccountDataControls } from "./account-data-controls";
import { SignedOutWelcome } from "./signed-out-welcome";
import { useAgeStepScreenData } from "../hooks/server/use-age-step-screen-data";
import { useAgeGateData } from "../hooks/server/use-age-gate-data";
import { formatDateOfBirthInput } from "../lib/date-of-birth-input";
import { t } from "../lib/i18n";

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
function isSignedOutRoute(pathname: string): boolean {
  return pathname.startsWith("/oauth") || pathname.startsWith("/account");
}

export function AgeGate({ children }: { children: React.ReactNode }) {
  const { user, authState, showLogin } = useCircles();
  const pathname = usePathname();
  const signedIn = authState === "authenticated" && !!user;
  const { status } = useAgeGateData({ signedIn });
  if (authState === "guest" && !isSignedOutRoute(pathname)) {
    return <SignedOutWelcome onSignIn={showLogin} />;
  }
  if (!signedIn) return <>{children}</>;
  if (status.isLoading) return <Loading />;
  if (status.data?.state === "accepted") return <>{children}</>;
  if (status.data?.state === "refused") return <AgeRefusedScreen />;
  if (status.data?.state === "suspended")
    return <SuspendedScreen onCheckAgain={() => void status.refetch()} />;
  if (status.data?.state === "pending_verification")
    return <AgePendingScreen onCheckAgain={() => void status.refetch()} />;
  if (status.data?.state === "required")
    return <AgeStepScreen onDone={() => void status.refetch()} />;
  if (status.error || !status.data) {
    return (
      <AgeShell title={t("ageGate.weCouldntCheckYourAccount")}>
        <Button
          title={t("common.tryAgain")}
          onPress={() => void status.refetch()}
        />
      </AgeShell>
    );
  }
  return (
    <AgeShell title={t("ageGate.weCouldntCheckYourAccount")}>
      <Button
        title={t("common.tryAgain")}
        onPress={() => void status.refetch()}
      />
    </AgeShell>
  );
}

function AgeShell({
  title,
  children,
  accountData = true,
  onCheckAgain,
}: {
  title: string;
  children?: React.ReactNode;
  /** Re-reads the age status, for states that can change without a restart. */
  onCheckAgain?: () => void;
  /** Download / delete controls: only for signed-in people. */
  accountData?: boolean;
}) {
  const { logout } = useCircles();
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
        <Heading style={TYPE.title}>{title}</Heading>
        {children}
        {onCheckAgain ? (
          <Button
            title={t("ageGate.checkAgain")}
            secondary
            onPress={onCheckAgain}
          />
        ) : null}
        <Button
          title={t("ageGate.signOut")}
          secondary
          onPress={() => void logout()}
        />
        {accountData ? <AccountDataControls /> : null}
      </View>
    </ScrollView>
  );
}

function AgeRefusedScreen() {
  return (
    <AgeShell title={t("ageGate.circlesIsntAvailableYet")}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.underMinimumAge")}
      </T>
    </AgeShell>
  );
}

function SuspendedScreen({ onCheckAgain }: { onCheckAgain: () => void }) {
  return (
    <AgeShell title={t("ageGate.accountSuspended")} onCheckAgain={onCheckAgain}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.accountSuspendedMessage")}
      </T>
    </AgeShell>
  );
}

function AgePendingScreen({ onCheckAgain }: { onCheckAgain: () => void }) {
  return (
    <AgeShell title={t("ageGate.checkingYourAge")} onCheckAgain={onCheckAgain}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.wereConfirmingYourAgeYoullBe")}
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
      setMessage(
        t(
          assessment.code === "format"
            ? "ageGate.dobFormat"
            : assessment.code === "future"
              ? "ageGate.dobFuture"
              : "ageGate.dobYear",
        ),
      );
      return;
    }
    setMessage(null);
    confirm.mutate({ dateOfBirth: value.trim() });
  }

  return (
    <AgeShell title={t("ageGate.whatsYourDateOfBirth")}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.circlesHasATeenSpaceFor")}
      </T>
      <Input
        label={t("ageGate.dateOfBirthYyyyMmDd")}
        value={value}
        onChangeText={(next) => setValue(formatDateOfBirthInput(next))}
        placeholder="2008-05-21"
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="numeric"
        keyboardType="number-pad"
        maxLength={10}
      />
      {preview?.kind === "band" ? (
        <T style={{ color: C.secondary }}>
          {t("ageGate.youllJoin", {
            value: t(
              preview.band === "teen"
                ? "ageGate.teenSpaceLabel"
                : "ageGate.adultSpaceLabel",
            ),
          })}
        </T>
      ) : null}
      {message ? <StatusMessage tone="error" message={message} /> : null}
      <Button
        title={t("ageGate.continue")}
        onPress={submit}
        loading={confirm.isPending}
        disabled={confirm.isPending || value.trim().length !== 10}
      />
    </AgeShell>
  );
}
