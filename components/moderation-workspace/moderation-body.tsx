import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, View } from "react-native";
import { Heading, C, Empty, Icon, Loading, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { ModerationReportSummary } from "./moderation-report-summary";
import { ModerationReportedPost } from "./moderation-reported-post";
import { ModerationReasons } from "./moderation-reasons";
import { ModerationDecisionPanel } from "./moderation-decision-panel";
import { ModerationHistory } from "./moderation-history";
import { ModerationFilterBar } from "./moderation-filter-bar";
import { ModerationCaseList } from "./moderation-case-list";

export function ModerationBody({
  authorityLocked,
  blockedBySelf,
  circleId,
  closeDetail,
  confirmationLayout,
  controlsDisabled,
  decisionLayout,
  detail,
  detailState,
  filter,
  isFinal,
  item,
  note,
  pendingDecision,
  queue,
  queueState,
  refreshCurrentAuthority,
  requestRemoval,
  resolutionStatus,
  selectCase,
  selectFilter,
  selected,
  selectedCaseId,
  setConfirmationWidth,
  setDecisionWidth,
  setWebRemoveConfirmation,
  submitResolution,
  updateNote,
  viewerId,
  webRemoveConfirmation,
}: Pick<
  ModerationWorkspaceModel,
  | "authorityLocked"
  | "blockedBySelf"
  | "circleId"
  | "closeDetail"
  | "confirmationLayout"
  | "controlsDisabled"
  | "decisionLayout"
  | "detail"
  | "detailState"
  | "filter"
  | "isFinal"
  | "item"
  | "note"
  | "pendingDecision"
  | "queue"
  | "queueState"
  | "refreshCurrentAuthority"
  | "requestRemoval"
  | "resolutionStatus"
  | "selectCase"
  | "selectFilter"
  | "selected"
  | "selectedCaseId"
  | "setConfirmationWidth"
  | "setDecisionWidth"
  | "setWebRemoveConfirmation"
  | "submitResolution"
  | "updateNote"
  | "viewerId"
  | "webRemoveConfirmation"
>) {
  return (
    <>
      {selectedCaseId !== null ? (
        <View style={{ gap: 16 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Reports queue"
            {...controlAccessibilityProps({ disabled: !!pendingDecision })}
            disabled={!!pendingDecision}
            onPress={closeDetail}
            style={({ pressed }) => [
              styles.queueBack,
              pressed && !pendingDecision && styles.pressed,
              !!pendingDecision && styles.disabled,
            ]}
          >
            <Icon name="chevron-back" size={18} color={C.green} />
            <T style={styles.backText}>Reports queue</T>
          </Pressable>

          {detailState.isLoading && !authorityLocked ? (
            <Loading />
          ) : authorityLocked ? (
            <Empty
              icon="shield-outline"
              title="Your moderation access changed."
              text="Refresh your current permissions before viewing or reviewing this report."
              action="Refresh permissions"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : detailState.isError || !selected || !item ? (
            <Empty
              icon="shield-outline"
              title="We couldn’t load this report."
              text="Reports are available only to current owners and moderators of this circle."
              action="Try again"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : (
            <>
              <ModerationReportSummary
                item={item}
                resolutionStatus={resolutionStatus}
              />

              <ModerationReportedPost selected={selected} />

              <ModerationReasons selected={selected} />

              <ModerationDecisionPanel
                blockedBySelf={blockedBySelf}
                confirmationLayout={confirmationLayout}
                controlsDisabled={controlsDisabled}
                decisionLayout={decisionLayout}
                isFinal={isFinal}
                item={item}
                note={note}
                pendingDecision={pendingDecision}
                requestRemoval={requestRemoval}
                setConfirmationWidth={setConfirmationWidth}
                setDecisionWidth={setDecisionWidth}
                setWebRemoveConfirmation={setWebRemoveConfirmation}
                submitResolution={submitResolution}
                updateNote={updateNote}
                webRemoveConfirmation={webRemoveConfirmation}
              />

              <ModerationHistory
                circleId={circleId}
                detail={detail}
                selected={selected}
                viewerId={viewerId}
              />
            </>
          )}
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          <View style={{ gap: 6 }}>
            <T style={s.eyebrow}>CIRCLE CARE</T>
            <Heading style={s.title}>Reports</Heading>
            <T style={styles.headingCopy}>
              Review reported moments for this circle. Reporter identities are
              never shown here.
            </T>
          </View>
          <ModerationFilterBar
            authorityLocked={authorityLocked}
            filter={filter}
            pendingDecision={pendingDecision}
            selectFilter={selectFilter}
          />

          {queueState.isLoading && !authorityLocked ? (
            <Loading />
          ) : authorityLocked ? (
            <Empty
              headingLevel={2}
              icon="shield-outline"
              title="Your moderation access changed."
              text="Refresh your current permissions before viewing or acting on these reports."
              action="Refresh permissions"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.isError ? (
            <Empty
              headingLevel={2}
              icon="shield-outline"
              title="We couldn’t load Reports."
              text="Reports are available only to current owners and moderators of this circle."
              action="Try again"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.items.length === 0 ? (
            <Empty
              headingLevel={2}
              icon="flag-outline"
              title={
                filter === "open" ? "No open reports." : "No resolved reports."
              }
              text={
                filter === "open"
                  ? "When this circle has a report to review, it will appear here."
                  : "Final Keep and Remove decisions will appear here."
              }
            />
          ) : (
            <View style={{ gap: 10 }}>
              <ModerationCaseList
                authorityLocked={authorityLocked}
                pendingDecision={pendingDecision}
                queue={queue}
                queueState={queueState}
                selectCase={selectCase}
              />
            </View>
          )}
        </View>
      )}
    </>
  );
}
