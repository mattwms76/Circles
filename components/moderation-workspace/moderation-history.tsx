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
}: Pick<ModerationWorkspaceModel, "circleId" | "detail" | "viewerId"> & {
  selected: NonNullable<ModerationWorkspaceModel["selected"]>;
}) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.caseHistory")}
      </Heading>
      {selected.appeal ? (
        <AppealSection
          circleId={circleId}
          viewerId={viewerId}
          caseId={selected.item.id}
          appeal={selected.appeal}
          selfReview={selected.item.blockedReason === "self_review"}
          onDecided={() => void detail.refetch()}
        />
      ) : null}
      <Heading level={3} style={styles.sectionTitle}>
        {t("moderation.reviewHistory")}
      </Heading>
      <ReviewHistory actions={selected.history} />
    </View>
  );
}
