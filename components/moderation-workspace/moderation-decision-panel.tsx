import { TextInput, View } from "react-native";
import { MODERATION_NOTE_MAX, moderationTextLength } from "@/shared/moderation";
import { Heading, Button, C, Icon, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";

export function ModerationDecisionPanel({
  blockedBySelf,
  confirmationLayout,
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
> & { item: NonNullable<ModerationWorkspaceModel["item"]> }) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        Decision
      </Heading>
      {isFinal ? (
        <View style={styles.finalNotice}>
          <Icon name="lock-closed-outline" size={19} color={C.green} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.finalTitle}>
              {item.status === "kept" ? "Kept — final" : "Removed — final"}
            </T>
            <T style={styles.muted}>
              Final cases are read-only and later reports do not reopen them
              automatically.
            </T>
          </View>
        </View>
      ) : blockedBySelf ? (
        <View style={styles.blockedNotice}>
          <Icon name="person-outline" size={20} color="#B44335" />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.blockedTitle}>You can’t review your own moment.</T>
            <T style={styles.muted}>
              Another current owner or moderator can review this report. It will
              remain open until then.
            </T>
          </View>
        </View>
      ) : (
        <>
          <T style={styles.muted}>
            Add an optional private reviewer note. It is limited to{" "}
            {MODERATION_NOTE_MAX} characters.
          </T>
          <TextInput
            accessibilityLabel="Resolution note"
            accessibilityHint="Optional note for the circle’s reviewer history."
            value={note}
            onChangeText={updateNote}
            editable={!controlsDisabled}
            multiline
            placeholder="Optional note for the review history"
            placeholderTextColor={C.secondary}
            style={[styles.noteInput, controlsDisabled && styles.disabled]}
          />
          <T style={styles.noteCount}>
            {moderationTextLength(note)}/{MODERATION_NOTE_MAX}
          </T>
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
              title={pendingDecision === "keep" ? "Keeping…" : "Keep moment"}
              accessibilityLabel="Keep moment"
              secondary
              loading={pendingDecision === "keep"}
              disabled={controlsDisabled}
              icon="checkmark-outline"
              onPress={() => submitResolution("keep")}
              style={decisionLayout.button}
            />
            <Button
              title={
                pendingDecision === "remove" ? "Removing…" : "Remove moment"
              }
              accessibilityLabel="Remove moment"
              loading={pendingDecision === "remove"}
              disabled={controlsDisabled}
              icon="trash-outline"
              onPress={requestRemoval}
              style={decisionLayout.button}
            />
          </View>
          {webRemoveConfirmation ? (
            <View
              accessibilityRole="alert"
              accessibilityLabel="Confirm removal"
              style={styles.webConfirmation}
            >
              <T style={styles.confirmationTitle}>Remove this moment?</T>
              <T style={styles.muted}>
                This records a final Remove decision and removes the current
                moment from the circle. It does not confirm provider-object
                erasure.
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
                  title="Cancel"
                  secondary
                  onPress={() => setWebRemoveConfirmation(false)}
                  style={confirmationLayout.button}
                />
                <Button
                  title="Confirm Remove"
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
