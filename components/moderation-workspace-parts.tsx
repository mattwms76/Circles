import { controlAccessibilityProps } from "../lib/control-accessibility";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import {
  type ModerationCase,
  type ModerationAction,
  type ModerationAppeal,
} from "@/shared/moderation";
import { moderationDecisionLabel } from "@/lib/moderation-ui";

import { Heading, ago, Button, C, Icon, s, T } from "./circles-ui";
import { formatModerationReportCount } from "./moderation-format";
import { styles } from "./moderation-workspace-styles";
import { useAppealSectionData } from "../hooks/server/use-appeal-section-data";

export type ResolutionStatus = {
  message: string;
  tone: "info" | "success" | "error";
};

export function isModerationConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const data = (error as { data?: unknown }).data;
  return (
    !!data &&
    typeof data === "object" &&
    (data as { code?: unknown }).code === "CONFLICT"
  );
}

export function CaseRow({
  item,
  disabled,
  onOpen,
}: {
  item: ModerationCase;
  disabled: boolean;
  onOpen: () => void;
}) {
  const isFinal = item.status !== "open";
  const statusLabel = isFinal
    ? item.status === "kept"
      ? "Kept — final"
      : "Removed — final"
    : "Open";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open report case ${item.id}`}
      accessibilityHint="Opens the current report details and review history."
      {...controlAccessibilityProps({ disabled })}
      disabled={disabled}
      onPress={onOpen}
      style={({ pressed }) => [
        s.card,
        styles.caseRow,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <View style={styles.caseIcon} accessible={false}>
        <Icon
          name={isFinal ? "checkmark-circle-outline" : "flag-outline"}
          size={21}
          color={isFinal ? C.green : C.coral}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <T style={styles.caseTitle}>
          {formatModerationReportCount(item.reportCount)}{" "}
          {item.reportCount === 1 ? "report" : "reports"}
        </T>
        <T style={styles.caseDetail}>
          Last reported {ago(item.lastReportedAt)} · {statusLabel}
        </T>
      </View>
      <Icon name="chevron-forward" size={19} color={C.muted} />
    </Pressable>
  );
}

export function AppealSection({
  circleId,
  viewerId,
  caseId,
  appeal,
  selfReview,
  onDecided,
}: {
  circleId: number;
  viewerId: number;
  caseId: number;
  appeal: ModerationAppeal;
  selfReview: boolean;
  onDecided: () => void;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<"uphold" | "overturn" | null>(null);
  const [failed, setFailed] = useState(false);
  const { decide } = useAppealSectionData();
  const decideNow = (decision: "uphold" | "overturn") => {
    setPending(decision);
    setFailed(false);
    decide.mutate(
      { circleId, viewerScope: viewerId, caseId, decision, note },
      {
        onSuccess: () => {
          setPending(null);
          onDecided();
        },
        onError: () => {
          setPending(null);
          setFailed(true);
        },
      },
    );
  };
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        Appeal
      </Heading>
      <T style={styles.muted}>
        {appeal.status === "pending"
          ? "The author appealed this removal."
          : appeal.status === "upheld"
            ? "This appeal was reviewed and the removal stands."
            : "This appeal was reviewed and the removal was overturned on the record. The deleted post itself cannot be restored."}
      </T>
      <T style={styles.historyNote}>{appeal.reason}</T>
      {appeal.decisionNote ? (
        <T style={styles.muted}>Reviewer note: {appeal.decisionNote}</T>
      ) : null}
      {appeal.status === "pending" ? (
        selfReview ? (
          <T style={styles.muted}>
            You can’t decide an appeal about your own post. Another current
            owner or moderator can review it.
          </T>
        ) : (
          <>
            <TextInput
              accessibilityLabel="Appeal decision note"
              value={note}
              onChangeText={setNote}
              editable={!pending}
              multiline
              placeholder="Optional note for the appeal record"
              placeholderTextColor={C.secondary}
              style={[styles.noteInput, pending && styles.disabled]}
            />
            <View style={styles.decisionActions}>
              <Button
                title={pending === "uphold" ? "Upholding…" : "Uphold removal"}
                accessibilityLabel="Uphold removal"
                secondary
                loading={pending === "uphold"}
                disabled={!!pending}
                onPress={() => decideNow("uphold")}
              />
              <Button
                title={pending === "overturn" ? "Overturning…" : "Overturn"}
                accessibilityLabel="Overturn removal"
                loading={pending === "overturn"}
                disabled={!!pending}
                onPress={() => decideNow("overturn")}
              />
            </View>
            {failed ? (
              <T style={styles.muted}>
                We couldn’t record that appeal decision. Please try again.
              </T>
            ) : null}
          </>
        )
      ) : null}
    </View>
  );
}

export function ReviewHistory({ actions }: { actions: ModerationAction[] }) {
  if (actions.length === 0) {
    return <T style={styles.muted}>No final decision has been recorded yet.</T>;
  }

  return (
    <View style={styles.history}>
      {actions.map((action) => (
        <View key={action.id} style={styles.historyRow}>
          <View style={styles.historyIcon} accessible={false}>
            <Icon
              name={
                action.decision === "remove"
                  ? "trash-outline"
                  : "checkmark-outline"
              }
              size={16}
              color={action.decision === "remove" ? C.coral : C.green}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <T style={styles.historyTitle}>
              {moderationDecisionLabel(action.decision)} by{" "}
              {action.reviewer?.name ?? "a former reviewer"}
            </T>
            <T style={styles.historyTime}>{ago(action.createdAt)}</T>
            {action.note ? (
              <T style={styles.historyNote}>{action.note}</T>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}
