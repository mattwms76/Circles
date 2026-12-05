import { d6Copy } from "../lib/design-d6-copy";
import {
  appealDraftState,
  overturnedAppealCopy,
} from "../lib/design-d6-appeal-outcome";
import { StatusMessage } from "./status-message";
import { controlAccessibilityProps } from "../lib/control-accessibility";
import { useSafetyActionScope } from "../hooks/use-safety-action-scope";
import { confirmAction } from "./safety-actions";
import { useState } from "react";
import { Pressable, View } from "react-native";

import {
  type ModerationCase,
  type ModerationAction,
  type ModerationAppeal,
  type ModerationContentOutcome,
  MODERATION_APPEAL_NOTE_MAX,
} from "../shared/moderation";
import { moderationDecisionLabel } from "@/lib/moderation-ui";

import { Heading, Input, ago, Button, C, Icon, s, T } from "./circles-ui";
import { formatModerationReportCount } from "./moderation-format";
import { styles } from "./moderation-workspace-styles";
import { useAppealSectionData } from "../hooks/server/use-appeal-section-data";
import { t } from "../lib/i18n";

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
      ? t("moderation.keptFinal")
      : t("moderation.removedFinal")
    : t("moderation.open");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("moderation.openReportCase", { id: item.id })}
      accessibilityHint={t("moderation.opensTheCurrentReportDetailsAnd")}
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
        <T variant="bodyStrong">{d6Copy("caseIdentity", { id: item.id })}</T>
        <T style={styles.caseTitle}>
          {formatModerationReportCount(item.reportCount)}{" "}
          {item.reportCount === 1 ? "report" : "reports"}
        </T>
        {item.appealStatus === "pending" && (
          <T
            accessibilityLabel={t("moderation.pendingAppeal")}
            style={styles.caseDetail}
          >
            {t("moderation.pendingAppeal")}
          </T>
        )}
        <T style={styles.caseDetail}>
          {t("moderation.lastReported", {
            lastReportedAt: ago(item.lastReportedAt),
            statusLabel,
          })}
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
  contentOutcome,
  confirmedPurged = false,
  selfReview,
  enabled = true,
  onDecided,
}: {
  circleId: number;
  viewerId: number;
  caseId: number;
  appeal: ModerationAppeal;
  contentOutcome?: ModerationContentOutcome;
  confirmedPurged?: boolean;
  selfReview: boolean;
  enabled?: boolean;
  onDecided: () => void;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<"uphold" | "overturn" | null>(null);
  const [failed, setFailed] = useState(false);
  const draft = appealDraftState(note, MODERATION_APPEAL_NOTE_MAX);
  const { decide } = useAppealSectionData();
  const scope = useSafetyActionScope(
    viewerId,
    `appeal:${circleId}:${caseId}`,
    enabled && !selfReview && appeal.status === "pending",
  );
  const decideNow = async (decision: "uphold" | "overturn") => {
    const operation = scope.capture();
    if (!operation || pending || draft.overLimit) return;
    setPending(decision);
    setFailed(false);
    if (decision === "uphold") {
      const ok = await confirmAction(
        t("moderation.upholdRemoval"),
        t("moderation.thisAppealWasReviewedAndThe"),
        t("moderation.upholdRemoval"),
      );
      if (!ok || !scope.isCurrent(operation)) {
        if (scope.isCurrent(operation)) setPending(null);
        return;
      }
    }
    if (!scope.isCurrent(operation)) return;
    decide.mutate(
      {
        circleId,
        viewerScope: viewerId,
        caseId,
        decision,
        note: draft.normalized,
      },
      {
        onSuccess: () => {
          if (!scope.isCurrent(operation)) return;
          setPending(null);
          onDecided();
        },
        onError: () => {
          if (!scope.isCurrent(operation)) return;
          setPending(null);
          setFailed(true);
        },
      },
    );
  };
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.appeal")}
      </Heading>
      <T style={styles.muted}>
        {appeal.status === "pending"
          ? t("moderation.theAuthorAppealedThisRemoval")
          : appeal.status === "upheld"
            ? t("moderation.thisAppealWasReviewedAndThe")
            : overturnedAppealCopy(contentOutcome, confirmedPurged)}
      </T>
      <T style={styles.historyNote}>{appeal.reason}</T>
      {appeal.decisionNote ? (
        <T style={styles.muted}>
          {t("moderation.reviewerNote", { decisionNote: appeal.decisionNote })}
        </T>
      ) : null}
      {appeal.status === "pending" ? (
        selfReview ? (
          <T style={styles.muted}>
            {t("moderation.youCantDecideAnAppealAbout")}
          </T>
        ) : (
          <>
            <Input
              label={t("moderation.appealDecisionNote")}
              accessibilityLabel={t("moderation.appealDecisionNote")}
              value={note}
              onChangeText={setNote}
              editable={enabled && !pending}
              multiline
              placeholder={t("moderation.optionalNoteForTheAppealRecord")}
              placeholderTextColor={C.secondary}
              style={[styles.noteInput, pending && styles.disabled]}
            />
            <T variant="meta" style={{ color: C.secondary }}>
              {d6Copy("appealLimit", {
                count: draft.count,
                max: MODERATION_APPEAL_NOTE_MAX,
              })}
            </T>
            <StatusMessage
              tone="error"
              message={
                draft.overLimit
                  ? d6Copy("appealShorten", {
                      excess: draft.excess,
                      max: MODERATION_APPEAL_NOTE_MAX,
                    })
                  : failed
                    ? d6Copy("moderatorAppealError")
                    : null
              }
            />
            <View style={styles.decisionActions}>
              <Button
                title={
                  pending === "uphold"
                    ? t("moderation.upholding")
                    : t("moderation.upholdRemoval")
                }
                accessibilityLabel={t("moderation.upholdRemoval")}
                secondary
                loading={pending === "uphold"}
                disabled={!enabled || !!pending || draft.overLimit}
                onPress={() => void decideNow("uphold")}
              />
              <Button
                title={
                  pending === "overturn"
                    ? t("moderation.overturning")
                    : t("moderation.overturn")
                }
                accessibilityLabel={t("moderation.overturnRemoval")}
                loading={pending === "overturn"}
                disabled={!enabled || !!pending || draft.overLimit}
                onPress={() => void decideNow("overturn")}
              />
            </View>
          </>
        )
      ) : null}
    </View>
  );
}

export function ReviewHistory({ actions }: { actions: ModerationAction[] }) {
  if (actions.length === 0) {
    return (
      <T style={styles.muted}>
        {t("moderation.noFinalDecisionHasBeenRecorded")}
      </T>
    );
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
              {t("moderation.by", {
                decision: moderationDecisionLabel(action.decision),
              })}{" "}
              {action.reviewer?.name ?? t("moderation.aFormerReviewer")}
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
