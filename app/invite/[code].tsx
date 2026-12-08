import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";

import { AppShell } from "@/components/app-shell";
import { Button, Empty, Heading, Loading, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import { errorReasonMessage } from "@/lib/error-reason";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/use-locale";
import { trpc } from "@/lib/trpc";
import { SPACE } from "@/lib/ui-scales";

/**
 * Deep-link landing for circle invite codes (`/invite/{code}`). Shows only the
 * circle name and privacy until the member redeems; private home content stays hidden.
 */
export default function InviteLandingScreen() {
  useLocale();
  const router = useRouter();
  const { code: rawCode } = useLocalSearchParams<{
    code?: string | string[];
  }>();
  const code = Array.isArray(rawCode) ? rawCode[0] : rawCode;
  const { authState, requireAuth, user } = useCircles();

  const preview = trpc.social.previewCircleInvite.useQuery(
    { code: code ?? "" },
    { enabled: Boolean(code && code.length >= 8) },
  );
  const redeem = trpc.social.redeemCircleInvite.useMutation();

  if (!code || code.length < 8) {
    return (
      <AppShell sidebar={false}>
        <Empty
          title={t("circle.inviteNotFound")}
          text={t("circle.inviteLinkInvalid")}
          action={t("common.exploreCircles")}
          onAction={() => router.replace("/(tabs)/discover")}
        />
      </AppShell>
    );
  }

  if (authState === "checking" || preview.isLoading) {
    return (
      <AppShell sidebar={false}>
        <Loading />
      </AppShell>
    );
  }

  if (preview.isError || !preview.data) {
    return (
      <AppShell sidebar={false}>
        <Empty
          title={t("circle.inviteNotFound")}
          text={errorReasonMessage(
            preview.error,
            t("circle.inviteLinkInvalid"),
          )}
          action={t("common.exploreCircles")}
          onAction={() => router.replace("/(tabs)/discover")}
        />
      </AppShell>
    );
  }

  const invite = preview.data;

  const onJoin = () => {
    if (authState !== "authenticated" || !user) {
      requireAuth();
      return;
    }
    void redeem
      .mutateAsync({ code: invite.code })
      .then((result) => {
        router.replace(`/circle/${result.circleId}`);
      })
      .catch(() => undefined);
  };

  return (
    <AppShell sidebar={false}>
      <View style={{ gap: SPACE[16], padding: SPACE[16] }}>
        <Heading>{t("circle.youreInvited")}</Heading>
        <T style={{ fontSize: 22, fontWeight: "700" }}>{invite.circleName}</T>
        <T>
          {invite.privacy === "private"
            ? t("circle.privateInviteBody", { name: invite.circleName })
            : t("circle.publicInviteBody", { name: invite.circleName })}
        </T>
        {invite.expiresAt ? (
          <T style={{ opacity: 0.75 }}>
            {t("circle.inviteExpires", {
              when: new Date(invite.expiresAt).toLocaleString(),
            })}
          </T>
        ) : null}
        {invite.alreadyJoined ? (
          <>
            <T>{t("circle.alreadyAMember")}</T>
            <Button
              title={t("circle.openCircle")}
              onPress={() => router.replace(`/circle/${invite.circleId}`)}
            />
          </>
        ) : (
          <Button
            title={t("circle.acceptInvite")}
            loading={redeem.isPending}
            disabled={redeem.isPending}
            onPress={onJoin}
          />
        )}
        {authState !== "authenticated" ? (
          <T>{t("circle.signInToOpenInvite")}</T>
        ) : null}
        {redeem.isError ? (
          <StatusMessage
            tone="error"
            message={errorReasonMessage(
              redeem.error,
              t("circle.inviteRedeemFailed"),
            )}
          />
        ) : null}
      </View>
    </AppShell>
  );
}
