import { View } from "react-native";
import { d6Copy } from "../../lib/design-d6-copy";
import { appealDraftState } from "../../lib/design-d6-appeal-outcome";
import { StatusMessage } from "../status-message";
import { MODERATION_NOTE_MAX } from "@/shared/moderation";
import { Heading, Input, Button, C, Icon, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";
import {
  removedContentHoldDaysLeft,
  type RemovedContentHold,
} from "@/shared/removed-content-hold";

/** How long a removed post is still held, for moderators; null when there is no hold. */
export function moderatorHoldLine(
  hold: RemovedContentHold | null | undefined,
  appealPending: boolean,
  now: Date = new Date(),
): string | null {
  if (!hold) return null;
  if (hold.purgedAt) return t("moderation.removedPermanentlyDeleted");
  const count = removedContentHoldDaysLeft(hold, now);
  if (count > 0) return t("moderation.removedHoldDaysLeft", { count });
  return appealPending
    ? t("moderation.removedHoldEndsWithAppeal")
    : t("moderation.removedHoldEnded");
}

export function ModerationDecisionPanel({
  blockedBySelf,
  confirmationLayout,
  hold,
  appealPending,
  controlsDisabled,
  decisionLayout,
  isFinal,
  item,
  note,
  pendingDecision,
  requestRemoval,
  setConfirmationWidth,
  setDecisionWidth,
  setWebRemoveConfirmation,
  submitResolution,
  updateNote,
  webRemoveConfirmation,
}: Pick<
  ModerationWorkspaceModel,
  | "blockedBySelf"
  | "confirmationLayout"
  | "controlsDisabled"
  | "decisionLayout"
  | "isFinal"
  | "note"
  | "pendingDecision"
  | "requestRemoval"
  | "setConfirmationWidth"
  | "setDecisionWidth"
  | "setWebRemoveConfirmation"
  | "submitResolution"
  | "updateNote"
  | "webRemoveConfirmation"
> & {
  item: NonNullable<ModerationWorkspaceModel["item"]>;
  hold?: RemovedContentHold | null;
  appealPending?: boolean;
}) {
  const draft = appealDraftState(note, MODERATION_NOTE_MAX);
  const holdLine =
    item.status === "removed"
      ? moderatorHoldLine(hold, appealPending === true)
      : null;
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.decision")}
      </Heading>
      {isFinal ? (
        <View style={styles.finalNotice}>
          <Icon name="lock-closed-outline" size={19} color={C.green} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.finalTitle}>
              {item.status === "kept"
                ? t("moderation.keptFinal")
                : t("moderation.removedFinal")}
            </T>
            <T style={styles.muted}>
              {t("moderation.finalCasesAreReadOnlyAnd")}
            </T>
            {holdLine ? <T style={styles.muted}>{holdLine}</T> : null}
          </View>
        </View>
      ) : blockedBySelf ? (
        <View style={styles.blockedNotice}>
          <Icon name="person-outline" size={20} color="#B44335" />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.blockedTitle}>
              {t("moderation.youCantReviewYourOwnMoment")}
            </T>
            <T style={styles.muted}>
              {t("moderation.anotherCurrentOwnerOrModeratorCan")}
            </T>
          </View>
        </View>
      ) : (
        <>
          <T style={styles.muted}>
            {t("moderation.addAnOptionalPrivateReviewerNote", {
              MODERATION_NOTE_MAX,
            })}
          </T>
          <Input
            label={t("moderation.resolutionNote")}
            accessibilityLabel={t("moderation.resolutionNote")}
            accessibilityHint={t(
              "moderation.optionalNoteForTheCirclesReviewer",
            )}
            value={note}
            onChangeText={updateNote}
            editable={!controlsDisabled}
            multiline
            placeholder={t("moderation.optionalNoteForTheReviewHistory")}
            placeholderTextColor={C.secondary}
            style={[styles.noteInput, controlsDisabled && styles.disabled]}
          />
          <T style={styles.noteCount}>
            {d6Copy("appealLimit", {
              count: draft.count,
              max: MODERATION_NOTE_MAX,
            })}
          </T>
          <StatusMessage
            tone="error"
            message={
              draft.overLimit
                ? d6Copy("appealShorten", {
                    excess: draft.excess,
                    max: MODERATION_NOTE_MAX,
                  })
                : null
            }
          />
          <View
            onLayout={(event) =>
              setDecisionWidth(event.nativeEvent.layout.width)
            }
            style={[
              styles.decisionActions,
              { flexDirection: decisionLayout.direction },
            ]}
          >
            <Button
              title={
                pendingDecision === "keep"
                  ? t("moderation.keeping")
                  : t("moderation.keepMoment")
              }
              accessibilityLabel={t("moderation.keepMoment")}
              secondary
              loading={pendingDecision === "keep"}
              disabled={controlsDisabled || draft.overLimit}
              icon="checkmark-outline"
              onPress={() => submitResolution("keep")}
              style={decisionLayout.button}
            />
            <Button
              title={
                pendingDecision === "remove"
                  ? t("moderation.removing")
                  : t("moderation.removeMoment")
              }
              accessibilityLabel={t("moderation.removeMoment")}
              loading={pendingDecision === "remove"}
              disabled={controlsDisabled || draft.overLimit}
              icon="trash-outline"
              onPress={requestRemoval}
              style={decisionLayout.button}
            />
          </View>
          {webRemoveConfirmation ? (
            <View
              accessibilityRole="alert"
              accessibilityLabel={t("moderation.confirmRemoval")}
              style={styles.webConfirmation}
            >
              <T style={styles.confirmationTitle}>
                {t("moderation.removeThisMoment")}
              </T>
              <T style={styles.muted}>
                {t("moderation.thisRecordsAFinalRemoveDecision")}
              </T>
              <View
                onLayout={(event) =>
                  setConfirmationWidth(event.nativeEvent.layout.width)
                }
                style={[
                  styles.decisionActions,
                  { flexDirection: confirmationLayout.direction },
                ]}
              >
                <Button
                  title={t("common.cancel")}
                  secondary
                  onPress={() => setWebRemoveConfirmation(false)}
                  style={confirmationLayout.button}
                />
                <Button
                  title={t("moderation.confirmRemove")}
                  disabled={draft.overLimit}
                  icon="trash-outline"
                  onPress={() => submitResolution("remove")}
                  style={confirmationLayout.button}
                />
              </View>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}
