import { Button, C, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { useCircles } from "@/hooks/circles-context";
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
      "End this stream?",
      `This ends ${hostName}'s stream for everyone and records it as an admin takedown.`,
      "End stream",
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
        title={takedown.isSuccess ? "Stream ended" : "End stream (admin)"}
        icon="ban-outline"
        secondary
        disabled={takedown.isSuccess}
        loading={takedown.isPending}
        accessibilityLabel={`End ${hostName}'s stream as an admin`}
        onPress={() => void onPress()}
      />
      {takedown.error ? (
        <T variant="meta" style={{ color: C.coral }} accessibilityRole="alert">
          {takedown.error.message}
        </T>
      ) : null}
    </>
  );
}
