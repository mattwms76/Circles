import { useState } from "react";
import { View, type HostInstance } from "react-native";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { ActionMenu, type ActionMenuItem } from "@/components/action-menu";
import {
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from "../shared/safety-reasons";
import { SPACE } from "../lib/ui-scales";
import { useContentActionsData } from "../hooks/server/use-content-actions-data";
import { useReportButtonData } from "../hooks/server/use-report-button-data";

/**
 * Files a report with the platform safety team. Reporters stay anonymous and a reason is
 * always required: callers only submit one of {@link REPORT_REASONS}.
 */
export function useReport({
  targetType,
  targetId,
  onSent,
}: {
  targetType: ReportTargetType;
  targetId: number;
  onSent?: () => void;
}) {
  const { notify, requireAuth } = useCircles();
  const { report } = useReportButtonData();
  const [sent, setSent] = useState(false);

  function submit(reason: ReportReason) {
    requireAuth(() => {
      report.mutate(
        { targetType, targetId, reason },
        {
          onSuccess: () => {
            setSent(true);
            onSent?.();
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

  return { submit, sent, pending: report.isPending };
}

/** The required reason step of a report: every reason, then Cancel. */
export function ReportReasons({
  targetLabel,
  pending,
  onPick,
  onCancel,
}: {
  targetLabel: string;
  pending: boolean;
  onPick: (reason: ReportReason) => void;
  onCancel: () => void;
}) {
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
          loading={pending}
          onPress={() => onPick(reason)}
        />
      ))}
      <Button title="Cancel" secondary onPress={onCancel} />
    </View>
  );
}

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
  const [open, setOpen] = useState(false);
  const { submit, sent, pending } = useReport({
    targetType,
    targetId,
    onSent: () => setOpen(false),
  });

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
    <ReportReasons
      targetLabel={targetLabel}
      pending={pending}
      onPick={submit}
      onCancel={() => setOpen(false)}
    />
  );
}

/**
 * Delete for your own comment or message, after a confirmation. Delete is a soft delete on the
 * server, so it disappears for everyone but is kept as evidence.
 */
export function useContentDelete({
  targetType,
  targetId,
  onRemoved,
}: {
  targetType: "comment" | "message";
  targetId: number;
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

  return { remove, noun, pending: del.isPending || delMessage.isPending };
}

/** Small row under a comment: Report for other people's content, Delete for your own. */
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
  const { remove, noun, pending } = useContentDelete({
    targetType,
    targetId,
    onRemoved,
  });

  return (
    <View style={{ flexDirection: "row", gap: SPACE[8], flexWrap: "wrap" }}>
      {own ? (
        <Button
          title="Delete"
          icon="trash-outline"
          accessibilityLabel={`Delete my ${noun}`}
          secondary
          loading={pending}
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

/**
 * The actions for one message or comment, kept out of the way in a menu opened by long-press
 * or the quiet "⋯" button: Report for other people's content (reason required, reporter stays
 * anonymous), Delete for your own (confirmed first).
 */
export function ContentActionsMenu({
  targetType,
  targetId,
  own,
  onRemoved,
  visible,
  onClose,
  title,
  triggerRef,
}: {
  targetType: "comment" | "message";
  targetId: number;
  own: boolean;
  onRemoved?: () => void;
  visible: boolean;
  onClose: () => void;
  title: string;
  triggerRef?: { current: HostInstance | null };
}) {
  const [step, setStep] = useState<"actions" | "report">("actions");
  const close = () => {
    setStep("actions");
    onClose();
  };
  const removal = useContentDelete({ targetType, targetId, onRemoved });
  const report = useReport({ targetType, targetId, onSent: close });
  const noun = removal.noun;

  const items: ActionMenuItem[] = own
    ? [
        {
          key: "delete",
          label: `Delete ${noun}`,
          icon: "trash-outline",
          accessibilityLabel: `Delete my ${noun}`,
          destructive: true,
          disabled: removal.pending,
          onSelect: () => void removal.remove(),
        },
      ]
    : [
        {
          key: "report",
          label: report.sent ? "Reported" : `Report ${noun}`,
          icon: "flag-outline",
          accessibilityLabel: report.sent
            ? `You reported this ${noun}`
            : `Report this ${noun}`,
          disabled: report.sent,
          keepOpen: true,
          onSelect: () => setStep("report"),
        },
      ];

  return (
    <ActionMenu
      visible={visible}
      onClose={close}
      title={step === "report" ? `Report this ${noun}` : title}
      items={items}
      triggerRef={triggerRef}
    >
      {step === "report" ? (
        <ReportReasons
          targetLabel={`this ${noun}`}
          pending={report.pending}
          onPick={report.submit}
          onCancel={close}
        />
      ) : undefined}
    </ActionMenu>
  );
}
