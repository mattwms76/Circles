import { useState } from "react";
import { View } from "react-native";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import {
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from "../shared/safety-reasons";
import { SPACE } from "../lib/ui-scales";
import { useContentActionsData } from "../hooks/server/use-content-actions-data";
import { useReportButtonData } from "../hooks/server/use-report-button-data";

/**
 * "Report" for a post, comment, message, person or live stream. Pressing it shows the reasons;
 * choosing one files the report with the platform safety team. Reporters stay anonymous.
 */
export function ReportButton({
  targetType,
  targetId,
  targetLabel,
  compact = false,
}: {
  targetType: ReportTargetType;
  targetId: number;
  /** Used in accessibility labels, for example the person's name. */
  targetLabel: string;
  compact?: boolean;
}) {
  const { notify, requireAuth } = useCircles();
  const { report } = useReportButtonData();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  function submit(reason: ReportReason) {
    requireAuth(() => {
      report.mutate(
        { targetType, targetId, reason },
        {
          onSuccess: () => {
            setSent(true);
            setOpen(false);
            notify(
              "Report received. Thank you for helping keep Circles safe.",
              "success",
            );
          },
          onError: () =>
            notify("We couldn’t send your report. Try again.", "error"),
        },
      );
    });
  }

  if (sent) {
    return (
      <T variant="meta" style={{ color: C.muted }}>
        Reported
      </T>
    );
  }
  if (!open) {
    return (
      <Button
        title="Report"
        icon="flag-outline"
        accessibilityLabel={`Report ${targetLabel}`}
        secondary
        style={compact ? { minHeight: 36 } : undefined}
        onPress={() => setOpen(true)}
      />
    );
  }
  return (
    <View
      accessibilityLabel={`Choose a reason to report ${targetLabel}`}
      style={{ gap: SPACE[8] }}
    >
      <T variant="meta" style={{ color: C.muted }}>
        Why are you reporting this?
      </T>
      {REPORT_REASONS.map((reason) => (
        <Button
          key={reason}
          title={reason}
          secondary
          loading={report.isPending}
          onPress={() => submit(reason)}
        />
      ))}
      <Button title="Cancel" secondary onPress={() => setOpen(false)} />
    </View>
  );
}

/**
 * Small row under a comment or message: Report for other people's content, Delete for your own.
 * Delete is a soft delete on the server, so it disappears for everyone but is kept as evidence.
 */
export function ContentActions({
  targetType,
  targetId,
  own,
  onRemoved,
}: {
  targetType: "comment" | "message";
  targetId: number;
  own: boolean;
  onRemoved?: () => void;
}) {
  const { notify } = useCircles();
  const { del, delMessage } = useContentActionsData();
  const noun = targetType === "comment" ? "comment" : "message";

  async function remove() {
    const ok = await confirmAction(
      `Delete this ${noun}?`,
      "It will disappear for everyone.",
      "Delete",
    );
    if (!ok) return;
    try {
      if (targetType === "comment")
        await del.mutateAsync({ commentId: targetId });
      else await delMessage.mutateAsync({ messageId: targetId });
      onRemoved?.();
    } catch {
      notify(`Couldn’t delete that ${noun}. Try again.`, "error");
    }
  }

  return (
    <View style={{ flexDirection: "row", gap: SPACE[8], flexWrap: "wrap" }}>
      {own ? (
        <Button
          title="Delete"
          icon="trash-outline"
          accessibilityLabel={`Delete my ${noun}`}
          secondary
          loading={del.isPending || delMessage.isPending}
          onPress={() => void remove()}
        />
      ) : (
        <ReportButton
          targetType={targetType}
          targetId={targetId}
          targetLabel={`this ${noun}`}
          compact
        />
      )}
    </View>
  );
}
