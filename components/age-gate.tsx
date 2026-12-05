import { StatusMessage } from "./status-message";
import { AgeVerificationProgress } from "./age-verification-progress";
import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { usePathname } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { assessDateOfBirth } from "../shared/age";
import { Button, C, Heading, Input, Loading, T } from "./circles-ui";
import { TYPE } from "../lib/ui-scales";
import { AccountDataControls } from "./account-data-controls";
import { SignedOutWelcome } from "./signed-out-welcome";
import { useAgeStepScreenData } from "../hooks/server/use-age-step-screen-data";
import { useAgeGateData } from "../hooks/server/use-age-gate-data";
import { t, localizeFixedMessage } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";
import {
  birthdatePreview,
  updateBirthdateEntry,
  type BirthdateSelection,
} from "../lib/design-d5-birthdate-entry";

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
  return (
    pathname.startsWith("/oauth") ||
    pathname.startsWith("/account") ||
    (pathname.startsWith("/invite/") &&
      pathname.slice(8).length <= 128 &&
      !pathname.slice(8).includes("/"))
  );
}

export function AgeGate({ children }: { children: React.ReactNode }) {
  useLocale();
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
  if (status.data?.state === "suspended") return <SuspendedScreen />;
  if (status.data?.state === "pending_verification")
    return <AgePendingScreen />;
  if (status.data?.state === "required")
    return (
      <AgeStepScreen
        key={`age:${user.id}`}
        onDone={() => void status.refetch()}
      />
    );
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
}: {
  title: string;
  children?: React.ReactNode;
  /** Download / delete controls: only for signed-in people. */
  accountData?: boolean;
}) {
  return (
    <ScrollView
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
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
        {accountData ? <AccountDataControls /> : null}
      </View>
    </ScrollView>
  );
}

function AgeRefusedScreen() {
  return (
    <AgeShell title={t("ageGate.circlesIsntAvailableYet")}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.underMinimum")}
      </T>
    </AgeShell>
  );
}

function SuspendedScreen() {
  return (
    <AgeShell title={t("ageGate.accountSuspended")}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.suspendedReason")}
      </T>
    </AgeShell>
  );
}

function AgePendingScreen() {
  return (
    <AgeShell title={t("ageGate.checkingYourAge")}>
      <T style={{ color: C.secondary, lineHeight: 21 }}>
        {t("ageGate.wereConfirmingYourAgeYoullBe")}
      </T>
      <AgeVerificationProgress />
    </AgeShell>
  );
}

function ageValidationCopy(reason: string): string {
  return reason === "Date of birth cannot be in the future."
    ? t("ageGate.d1AgeFuture")
    : reason === "Check the year of your date of birth."
      ? t("ageGate.d1AgeYear")
      : t("ageGate.d1AgeFormat");
}

function AgeStepScreen({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [selection, setSelection] = useState<BirthdateSelection>({
    start: 0,
    end: 0,
  });
  const [message, setMessage] = useState<string | null>(null);
  const { confirm } = useAgeStepScreenData({ onDone, setMessage });
  const completeEntry = value.replace(/\D/g, "").length >= 8;
  const preview = completeEntry ? assessDateOfBirth(value) : null;
  const interpretedDate = birthdatePreview(value);
  const validation =
    preview?.kind === "invalid" ? ageValidationCopy(preview.reason) : null;

  function submit() {
    if (confirm.isPending) return;
    const assessment = assessDateOfBirth(value);
    if (assessment.kind === "invalid") {
      setMessage(ageValidationCopy(assessment.reason));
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
        onChangeText={(next) => {
          const entry = updateBirthdateEntry(value, next, selection);
          setValue(entry.value);
          setSelection(entry.selection);
          setMessage(null);
        }}
        selection={selection}
        onSelectionChange={({ nativeEvent }) =>
          setSelection(nativeEvent.selection)
        }
        accessibilityLabel={t("ageGate.dateOfBirthYyyyMmDd")}
        accessibilityHint={t("ageGate.birthdateEntryHelp")}
        editable={!confirm.isPending}
        keyboardType="number-pad"
        placeholder="2008-05-21"
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="numeric"
      />
      <T style={{ color: C.secondary }}>{t("ageGate.birthdateEntryHelp")}</T>
      {interpretedDate && (
        <T
          testID="birthdate-interpreted-date"
          style={{ color: C.secondary, lineHeight: 21 }}
        >
          {t("ageGate.interpretedDate", { date: interpretedDate })}
        </T>
      )}
      {preview?.kind === "band" ? (
        <T style={{ color: C.secondary }}>
          {t("ageGate.youllJoin", {
            value: t(
              preview.band === "teen"
                ? "ageGate.teenBand"
                : "ageGate.adultBand",
            ),
          })}
        </T>
      ) : null}
      {preview?.kind === "under_minimum" && (
        <T style={{ color: C.secondary }}>{t("ageGate.underMinimum")}</T>
      )}
      <StatusMessage
        message={validation ?? localizeFixedMessage(message, ["ageGate"])}
        tone="error"
      />
      <Button
        title={t("ageGate.continue")}
        onPress={submit}
        loading={confirm.isPending}
        disabled={confirm.isPending || !completeEntry}
      />
    </AgeShell>
  );
}
