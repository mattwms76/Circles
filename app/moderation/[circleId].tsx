import { useLocalSearchParams, useRouter } from "expo-router";
import { ModerationWorkspace } from "@/components/moderation-workspace";
import { AppShell } from "@/components/app-shell";
import { Empty, Loading } from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import { moderationScopeKey } from "@/lib/moderation-ui";
import { resolveModerationRouteAuthGate } from "@/lib/moderation-authority";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function ModerationReportsScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { circleId: rawCircleId, caseId: rawCaseId } = useLocalSearchParams<{
    circleId?: string | string[];
    caseId?: string | string[];
  }>();
  const circleId = parsePositiveSafeId(rawCircleId);
  const caseId = parsePositiveSafeId(rawCaseId);
  const router = useRouter();
  const { authState, refresh, showLogin, user } = useCircles();
  const authGate = resolveModerationRouteAuthGate({
    authState,
    hasUser: !!user,
  });

  if (!circleId) {
    return (
      <AppShell>
        <Empty
          icon="shield-outline"
          title={t("moderation.thisReportsLinkIsntValid")}
          text={t("moderation.returnToACircleToReview")}
          action={t("common.findCircles")}
          onAction={() => router.replace("/circles")}
        />
      </AppShell>
    );
  }

  if (authGate === "auth-error") {
    return (
      <AppShell>
        <Empty
          icon="shield-outline"
          title={t("common.weCouldntConfirmYourSignIn")}
          text={t("moderation.checkYourConnectionThenTryAgain")}
          action={t("common.tryAgain")}
          onAction={refresh}
        />
      </AppShell>
    );
  }

  if (authGate === "checking") {
    return (
      <AppShell>
        <Loading />
      </AppShell>
    );
  }

  if (authGate === "guest" || !user) {
    return (
      <AppShell>
        <Empty
          icon="shield-outline"
          title={t("moderation.reportsAreForCircleManagers")}
          text={t("moderation.signInWithAnOwnerOr")}
          action={t("common.signIn")}
          onAction={showLogin}
        />
      </AppShell>
    );
  }

  const scope = { circleId, viewerScope: user.id };
  return (
    <AppShell>
      <ModerationWorkspace
        key={`${moderationScopeKey(scope)}:${caseId ?? "queue"}`}
        circleId={circleId}
        viewerId={user.id}
        initialCaseId={caseId}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(`/circle/${circleId}`)
        }
      />
    </AppShell>
  );
}
