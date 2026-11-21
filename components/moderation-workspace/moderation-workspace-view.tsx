import { View } from "react-native";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { ModerationHeader } from "./moderation-header";
import { ModerationAuthorityNotice } from "./moderation-authority-notice";
import { ModerationBody } from "./moderation-body";

export function ModerationWorkspaceView({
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
  onBack,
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
  | "onBack"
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
    <View style={styles.screen}>
      <ModerationHeader onBack={onBack} selectedCaseId={selectedCaseId} />

      <ModerationAuthorityNotice
        authorityLocked={authorityLocked}
        refreshCurrentAuthority={refreshCurrentAuthority}
      />

      <ModerationBody
        authorityLocked={authorityLocked}
        blockedBySelf={blockedBySelf}
        circleId={circleId}
        closeDetail={closeDetail}
        confirmationLayout={confirmationLayout}
        controlsDisabled={controlsDisabled}
        decisionLayout={decisionLayout}
        detail={detail}
        detailState={detailState}
        filter={filter}
        isFinal={isFinal}
        item={item}
        note={note}
        pendingDecision={pendingDecision}
        queue={queue}
        queueState={queueState}
        refreshCurrentAuthority={refreshCurrentAuthority}
        requestRemoval={requestRemoval}
        resolutionStatus={resolutionStatus}
        selectCase={selectCase}
        selectFilter={selectFilter}
        selected={selected}
        selectedCaseId={selectedCaseId}
        setConfirmationWidth={setConfirmationWidth}
        setDecisionWidth={setDecisionWidth}
        setWebRemoveConfirmation={setWebRemoveConfirmation}
        submitResolution={submitResolution}
        updateNote={updateNote}
        viewerId={viewerId}
        webRemoveConfirmation={webRemoveConfirmation}
      />
    </View>
  );
}
