import { Button, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { CaseRow } from "../moderation-workspace-parts";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationCaseList({
  authorityLocked,
  pendingDecision,
  queue,
  queueState,
  selectCase,
}: Pick<
  ModerationWorkspaceModel,
  "authorityLocked" | "pendingDecision" | "queue" | "queueState" | "selectCase"
>) {
  return (
    <>
      {queueState.items.map((caseItem) => (
        <CaseRow
          key={caseItem.id}
          item={caseItem}
          disabled={
            authorityLocked ||
            !queueState.isAuthorityAvailable ||
            !!pendingDecision
          }
          onOpen={() => selectCase(caseItem.id)}
        />
      ))}
      {queueState.pages.at(-1)?.nextCursor ? (
        <Button
          title={t("moderation.showMoreReports")}
          secondary
          loading={queue.isFetchingNextPage}
          disabled={
            authorityLocked ||
            !queueState.isAuthorityAvailable ||
            !!pendingDecision ||
            queue.isFetchingNextPage
          }
          onPress={() => void queue.fetchNextPage()}
          style={{ alignSelf: "center", marginTop: 4 }}
        />
      ) : (
        <T style={styles.endCopy}>
          {t("moderation.youveReachedTheEndOfThese")}
        </T>
      )}
    </>
  );
}
