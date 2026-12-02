import { useRef, useState } from "react";
import type { HostInstance, ViewStyle } from "react-native";

import {
  ActionMenu,
  MoreButton,
  type ActionMenuItem,
} from "@/components/action-menu";
import { C } from "@/components/circles-ui";
import { ReportReasons, useReport } from "@/components/report-controls";
import { usePersonSafety } from "@/components/safety-actions";
import { t } from "../lib/i18n";

/**
 * One quiet "⋯" button for everything safety-related about a person: Mute (or Unmute), Report
 * (reason required, reporter stays anonymous) and Block (destructive, confirmed, always last).
 * Used in the direct-conversation header and on another person's profile.
 */
export function PersonSafetyMenu({
  targetUserId,
  targetName,
  onChanged,
  style,
}: {
  targetUserId: number;
  targetName: string;
  onChanged?: (change: "blocked" | "muted" | "unmuted") => void;
  style?: ViewStyle;
}) {
  const trigger = useRef<HostInstance | null>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"actions" | "report">("actions");
  const close = () => {
    setStep("actions");
    setOpen(false);
  };
  const safety = usePersonSafety({ targetUserId, targetName, onChanged });
  const report = useReport({
    targetType: "user",
    targetId: targetUserId,
    onSent: close,
  });
  const { label } = safety;

  const items: ActionMenuItem[] = [
    {
      key: "mute",
      label: safety.isMuted ? t("profile.unmute") : t("profile.mute"),
      icon: safety.isMuted ? "volume-high-outline" : "volume-mute-outline",
      accessibilityLabel: `${safety.isMuted ? t("profile.unmute") : t("profile.mute")} ${label}`,
      disabled: safety.busy,
      onSelect: () => void safety.onMute(),
    },
    {
      key: "report",
      label: report.sent ? t("profile.reported") : t("profile.report2"),
      icon: "flag-outline",
      accessibilityLabel: report.sent
        ? t("profile.youReported", { label })
        : t("profile.report", { label }),
      disabled: report.sent,
      keepOpen: true,
      onSelect: () => setStep("report"),
    },
    {
      key: "block",
      label: t("profile.block"),
      icon: "ban-outline",
      accessibilityLabel: t("profile.block2", { label }),
      destructive: true,
      disabled: safety.busy,
      onSelect: () => void safety.onBlock(),
    },
  ];

  return (
    <>
      <MoreButton
        buttonRef={trigger}
        label={t("profile.moreActionsFor", { label })}
        expanded={open}
        onPress={() => setOpen(true)}
        color={C.ink}
        style={{ width: 44, height: 44, borderRadius: 22, ...style }}
        testID="person-safety-menu-trigger"
      />
      <ActionMenu
        visible={open}
        onClose={close}
        title={step === "report" ? t("profile.report", { label }) : label}
        items={items}
        triggerRef={trigger}
        testID="person-safety-menu"
      >
        {step === "report" ? (
          <ReportReasons
            targetLabel={label}
            pending={report.pending}
            onPick={report.submit}
            onCancel={close}
          />
        ) : undefined}
      </ActionMenu>
    </>
  );
}
