import { useRef, useState } from "react";
import { useSafetyActionScope } from "../hooks/use-safety-action-scope";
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
import { t } from "../lib/i18n";

const REPORT_REASON_KEYS = {
  "Harassment or bullying": "safety.reasonHarassment",
  "Hate or violence": "safety.reasonHate",
  "Sexual or inappropriate content": "safety.reasonSexual",
  "Child safety concern": "safety.reasonChild",
  "Spam or scam": "safety.reasonSpam",
  "Something else": "safety.reasonOther",
} as const;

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
  const { user, notify, requireAuth } = useCircles();
  const scope = useSafetyActionScope(
    user?.id ?? null,
    `${targetType}:${targetId}`,
  );
  const flight = useRef(false);
  const { report } = useReportButtonData();
  const identity = `${user?.id ?? "guest"}:${targetType}:${targetId}`;
  const [sentScope, setSentScope] = useState<string | null>(null);
  const sent = sentScope === identity;

  function submit(reason: ReportReason) {
    const operation = scope.capture();
    if (!operation || flight.current || sent) return;
    requireAuth(() => {
      if (!scope.isCurrent(operation)) return;
      flight.current = true;
      report.mutate(
        { targetType, targetId, reason, viewerScope: operation.actorId },
        {
          onSuccess: () => {
            if (!scope.isCurrent(operation)) return;
            setSentScope(identity);
            onSent?.();
            notify(t("safety.reportReceivedThankYouForHelping"), "success");
          },
          onError: () => {
            if (scope.isCurrent(operation))
              notify(t("safety.weCouldntSendYourReportTry"), "error");
          },
          onSettled: () => {
            flight.current = false;
          },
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
      accessibilityLabel={t("safety.chooseAReasonToReport", { targetLabel })}
      style={{ gap: SPACE[8] }}
    >
      <T variant="meta" style={{ color: C.muted }}>
        {t("safety.whyAreYouReportingThis")}
      </T>
      {REPORT_REASONS.map((reason) => (
        <Button
          key={reason}
          title={t(REPORT_REASON_KEYS[reason])}
          secondary
          loading={pending}
          disabled={pending}
          onPress={() => onPick(reason)}
        />
      ))}
      <Button title={t("common.cancel")} secondary onPress={onCancel} />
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
        {t("safety.reported")}
      </T>
    );
  }
  if (!open) {
    return (
      <Button
        title={t("safety.report")}
        icon="flag-outline"
        accessibilityLabel={t("safety.report2", { targetLabel })}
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
function useContentDelete({
  targetType,
  targetId,
  onRemoved,
  manager = false,
  enabled = true,
}: {
  targetType: "comment" | "message";
  targetId: number;
  onRemoved?: () => void;
  manager?: boolean;
  enabled?: boolean;
}) {
  const { user, notify } = useCircles();
  const scope = useSafetyActionScope(
    user?.id ?? null,
    `${targetType}:${targetId}:${manager}`,
    enabled,
  );
  const flight = useRef(false);
  const { del, delMessage } = useContentActionsData();
  const noun =
    targetType === "comment"
      ? t("safety.commentNoun")
      : t("safety.messageNoun");

  async function remove() {
    const operation = scope.capture();
    if (!operation || flight.current) return;
    flight.current = true;
    const ok = await confirmAction(
      manager
        ? t("safety.removeContentQuestion", { noun })
        : t("safety.deleteThis", { noun }),
      t("safety.itWillDisappearForEveryone"),
      manager ? t("moderation.remove") : t("common.delete"),
    );
    if (!ok || !scope.isCurrent(operation)) {
      flight.current = false;
      return;
    }
    try {
      if (targetType === "comment")
        await del.mutateAsync({
          commentId: targetId,
          viewerScope: operation.actorId,
        });
      else
        await delMessage.mutateAsync({
          messageId: targetId,
          viewerScope: operation.actorId,
        });
      if (scope.isCurrent(operation)) onRemoved?.();
    } catch {
      if (scope.isCurrent(operation))
        notify(t("safety.couldntDeleteThatTryAgain", { noun }), "error");
    } finally {
      flight.current = false;
    }
  }

  return { remove, noun, pending: del.isPending || delMessage.isPending };
}

/** Small row under a comment: Report for other people's content, Delete for your own. */
export function ContentActions({
  targetType,
  targetId,
  own,
  canManage = false,
  enabled = true,
  onRemoved,
}: {
  targetType: "comment" | "message";
  targetId: number;
  own: boolean;
  canManage?: boolean;
  enabled?: boolean;
  onRemoved?: () => void;
}) {
  const { remove, noun, pending } = useContentDelete({
    targetType,
    targetId,
    onRemoved,
    manager: !own && canManage,
    enabled,
  });

  return (
    <View style={{ flexDirection: "row", gap: SPACE[8], flexWrap: "wrap" }}>
      {own || canManage ? (
        <Button
          title={own ? t("common.delete") : t("moderation.remove")}
          icon="trash-outline"
          accessibilityLabel={
            own
              ? t("safety.deleteMy", { noun })
              : t("safety.removeContent", { noun })
          }
          secondary
          loading={pending}
          disabled={!enabled || pending}
          onPress={() => void remove()}
        />
      ) : null}
      {!own && enabled ? (
        <ReportButton
          targetType={targetType}
          targetId={targetId}
          targetLabel={t("safety.thisContent", { noun })}
          compact
        />
      ) : null}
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
  canManage = false,
  enabled = true,
  onRemoved,
  visible,
  onClose,
  title,
  triggerRef,
}: {
  targetType: "comment" | "message";
  targetId: number;
  own: boolean;
  canManage?: boolean;
  enabled?: boolean;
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
  const removal = useContentDelete({
    targetType,
    targetId,
    onRemoved,
    manager: !own && canManage,
    enabled,
  });
  const report = useReport({ targetType, targetId, onSent: close });
  const noun = removal.noun;

  const items: ActionMenuItem[] =
    own || canManage
      ? [
          {
            key: own ? "delete" : "remove",
            label: own
              ? t("safety.delete", { noun })
              : t("safety.removeContent", { noun }),
            icon: "trash-outline",
            accessibilityLabel: own
              ? t("safety.deleteMy", { noun })
              : t("safety.removeContent", { noun }),
            destructive: true,
            disabled: !enabled || removal.pending,
            onSelect: () => void removal.remove(),
          },
        ]
      : [
          {
            key: "report",
            label: report.sent
              ? t("safety.reported")
              : t("safety.report3", { noun }),
            icon: "flag-outline",
            accessibilityLabel: report.sent
              ? t("safety.youReportedThis", { noun })
              : t("safety.reportThis", { noun }),
            disabled: report.sent,
            keepOpen: true,
            onSelect: () => setStep("report"),
          },
        ];

  if (!own && canManage)
    items.push({
      key: "report",
      label: t("safety.report3", { noun }),
      icon: "flag-outline",
      disabled: !enabled || report.sent || report.pending,
      keepOpen: true,
      onSelect: () => setStep("report"),
    });

  return (
    <ActionMenu
      visible={visible}
      onClose={close}
      title={step === "report" ? t("safety.reportThis", { noun }) : title}
      items={items}
      triggerRef={triggerRef}
    >
      {step === "report" ? (
        <ReportReasons
          targetLabel={t("safety.thisContent", { noun })}
          pending={report.pending}
          onPick={report.submit}
          onCancel={close}
        />
      ) : undefined}
    </ActionMenu>
  );
}
