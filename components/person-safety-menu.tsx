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
      label: safety.isMuted ? "Unmute" : "Mute",
      icon: safety.isMuted ? "volume-high-outline" : "volume-mute-outline",
      accessibilityLabel: `${safety.isMuted ? "Unmute" : "Mute"} ${label}`,
      disabled: safety.busy,
      onSelect: () => void safety.onMute(),
    },
    {
      key: "report",
      label: report.sent ? "Reported" : "Report",
      icon: "flag-outline",
      accessibilityLabel: report.sent
        ? `You reported ${label}`
        : `Report ${label}`,
      disabled: report.sent,
      keepOpen: true,
      onSelect: () => setStep("report"),
    },
    {
      key: "block",
      label: "Block",
      icon: "ban-outline",
      accessibilityLabel: `Block ${label}`,
      destructive: true,
      disabled: safety.busy,
      onSelect: () => void safety.onBlock(),
    },
  ];

  return (
    <>
      <MoreButton
        buttonRef={trigger}
        label={`More actions for ${label}`}
        expanded={open}
        onPress={() => setOpen(true)}
        color={C.ink}
        style={{ width: 44, height: 44, borderRadius: 22, ...style }}
        testID="person-safety-menu-trigger"
      />
      <ActionMenu
        visible={open}
        onClose={close}
        title={step === "report" ? `Report ${label}` : label}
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
