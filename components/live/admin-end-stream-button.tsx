import { Button } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { confirmAction } from "@/components/safety-actions";
import { useCircles } from "@/hooks/circles-context";
import { t } from "@/lib/i18n";
import { useAdminLiveTakedown } from "@/hooks/server/use-admin-live-takedown";
import { canAdminEndStream } from "@/lib/admin-live";

/**
 * Lets a platform admin end someone else's live stream. The server records it as a takedown
 * (kept as evidence, closes open reports, and the stream stays ended even if later restored).
 */
export function AdminEndStreamButton({
  streamId,
  hostId,
  hostName,
}: {
  streamId: number;
  hostId: number;
  hostName: string;
}) {
  const { user } = useCircles();
  const takedown = useAdminLiveTakedown();
  if (!canAdminEndStream(user, hostId)) return null;

  const onPress = async () => {
    const ok = await confirmAction(
      t("live.adminEndStreamConfirmTitle"),
      t("live.adminEndStreamConfirmBody", { name: hostName }),
      t("live.adminEndStreamConfirm"),
    );
    if (!ok) return;
    takedown.mutate({
      targetType: "live_stream",
      targetId: streamId,
      reason: "Ended by a platform admin from the live room.",
    });
  };

  return (
    <>
      <Button
        title={
          takedown.isSuccess
            ? t("live.adminStreamEnded")
            : t("live.adminEndStream")
        }
        icon="ban-outline"
        secondary
        disabled={takedown.isSuccess}
        loading={takedown.isPending}
        accessibilityLabel={t("live.adminEndStreamLabel", { name: hostName })}
        onPress={() => void onPress()}
      />
      {takedown.error ? (
        <StatusMessage
          tone="error"
          message={t("common.checkYourConnectionAndTryAgain")}
        />
      ) : null}
    </>
  );
}
