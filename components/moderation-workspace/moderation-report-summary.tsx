import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Heading, ago, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { formatModerationReportCount } from "../moderation-format";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";

export function ModerationReportSummary({
  item,
  resolutionStatus,
}: Pick<ModerationWorkspaceModel, "resolutionStatus"> & {
  item: NonNullable<ModerationWorkspaceModel["item"]>;
}) {
  return (
    <View style={{ gap: 6 }}>
      <T style={s.eyebrow}>REPORT CASE</T>
      <Heading style={s.title}>Review reports</Heading>
      <T style={styles.headingCopy}>
        {formatModerationReportCount(item.reportCount)}{" "}
        {item.reportCount === 1 ? "report" : "reports"} · last reported{" "}
        {ago(item.lastReportedAt)}
      </T>
      <StatusMessage
        message={resolutionStatus?.message}
        tone={resolutionStatus?.tone}
        testID="moderation-resolution-status"
        style={styles.statusMessage}
      />
    </View>
  );
}
