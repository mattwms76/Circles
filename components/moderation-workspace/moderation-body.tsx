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
import { t } from "../../lib/i18n";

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
            accessibilityLabel={t("moderation.backToReportsQueue")}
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
            <T style={styles.backText}>{t("moderation.reportsQueue")}</T>
          </Pressable>

          {detailState.isLoading && !authorityLocked ? (
            <Loading />
          ) : authorityLocked ? (
            <Empty
              icon="shield-outline"
              title={t("moderation.yourModerationAccessChanged")}
              text={t("moderation.refreshYourCurrentPermissionsBeforeViewing")}
              action={t("common.refreshPermissions")}
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : detailState.isError || !selected || !item ? (
            <Empty
              icon="shield-outline"
              title={t("moderation.weCouldntLoadThisReport")}
              text={t("moderation.reportsAreAvailableOnlyToCurrent")}
              action={t("common.tryAgain")}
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
                hold={selected.hold}
                appealPending={selected.appeal?.status === "pending"}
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
                detailState={detailState}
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
            <T style={s.eyebrow}>{t("moderation.circleCare")}</T>
            <Heading style={s.title}>{t("common.reports")}</Heading>
            <T style={styles.headingCopy}>
              {t("moderation.reviewReportedMomentsForThisCircle")}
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
              title={t("moderation.yourModerationAccessChanged")}
              text={t("moderation.refreshYourCurrentPermissionsBeforeViewing2")}
              action={t("common.refreshPermissions")}
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.isError ? (
            <Empty
              headingLevel={2}
              icon="shield-outline"
              title={t("moderation.weCouldntLoadReports")}
              text={t("moderation.reportsAreAvailableOnlyToCurrent")}
              action={t("common.tryAgain")}
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.items.length === 0 ? (
            <Empty
              headingLevel={2}
              icon="flag-outline"
              title={
                filter === "pending_appeals"
                  ? t("moderation.noPendingAppeals")
                  : filter === "open"
                    ? t("moderation.noOpenReports")
                    : t("moderation.noResolvedReports")
              }
              text={
                filter === "pending_appeals"
                  ? t("moderation.pendingAppealsDescription")
                  : filter === "open"
                    ? t("moderation.whenThisCircleHasAReport")
                    : t("moderation.finalKeepAndRemoveDecisionsWill")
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
