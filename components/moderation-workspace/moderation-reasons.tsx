import { View } from "react-native";
import { Heading, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { formatModerationReportCount } from "../moderation-format";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationReasons({
  selected,
}: {
  selected: NonNullable<ModerationWorkspaceModel["selected"]>;
}) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.whyPeopleReportedThis")}
      </Heading>
      {selected.reasons.length ? (
        <View style={{ gap: 8 }}>
          {selected.reasons.map((reason) => (
            <View key={reason.reason} style={styles.reasonRow}>
              <T style={styles.reasonText}>{reason.reason}</T>
              <T style={styles.reasonCount}>
                {formatModerationReportCount(reason.count)}{" "}
                {reason.count === 1 ? "report" : "reports"}
              </T>
            </View>
          ))}
        </View>
      ) : (
        <T style={styles.muted}>
          {t("moderation.noReportReasonsAreAvailable")}
        </T>
      )}
    </View>
  );
}
