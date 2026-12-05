import { View } from "react-native";
import { Heading, s } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { AppealSection, ReviewHistory } from "../moderation-workspace-parts";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationHistory({
  circleId,
  detail,
  selected,
  viewerId,
  detailState,
}: Pick<
  ModerationWorkspaceModel,
  "circleId" | "detail" | "viewerId" | "detailState"
> & {
  selected: NonNullable<ModerationWorkspaceModel["selected"]>;
}) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.reviewHistory")}
      </Heading>
      {selected.appeal ? (
        <AppealSection
          enabled={detailState.isAuthorityAvailable}
          key={`${viewerId}:${circleId}:${selected.item.id}`}
          circleId={circleId}
          viewerId={viewerId}
          caseId={selected.item.id}
          appeal={selected.appeal}
          contentOutcome={selected.contentOutcome}
          confirmedPurged={!!selected.hold?.purgedAt}
          selfReview={selected.item.blockedReason === "self_review"}
          onDecided={() => void detail.refetch()}
        />
      ) : null}
      <ReviewHistory actions={selected.history} />
    </View>
  );
}
