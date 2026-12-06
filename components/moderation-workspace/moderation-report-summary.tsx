import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Heading, ago, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { formatModerationReportCount } from "../moderation-format";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";
import { ReportReviewRequired } from "./report-review-required";

export function ModerationReportSummary({
  item,
  resolutionStatus,
}: Pick<ModerationWorkspaceModel, "resolutionStatus"> & {
  item: NonNullable<ModerationWorkspaceModel["item"]>;
}) {
  return (
    <View style={{ gap: 6 }}>
      <T style={s.eyebrow}>{t("moderation.reportCase")}</T>
      <Heading style={s.title}>{t("moderation.reviewReports")}</Heading>
      <T style={styles.headingCopy}>
        {t("moderation.lastReported2", {
          reportCount: formatModerationReportCount(item.reportCount),
          value: item.reportCount === 1 ? "report" : "reports",
          lastReportedAt: ago(item.lastReportedAt),
        })}
      </T>
      <ReportReviewRequired item={item} />
      <StatusMessage
        message={resolutionStatus?.message}
        tone={resolutionStatus?.tone}
        testID="moderation-resolution-status"
        style={styles.statusMessage}
      />
    </View>
  );
}
