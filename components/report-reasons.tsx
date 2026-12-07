import { View } from "react-native";

import { Button, C, T } from "./circles-ui";
import { reportReasonLabel } from "../lib/i18n/labels";
import { REPORT_REASONS, type ReportReason } from "../shared/safety-reasons";
import { SPACE } from "../lib/ui-scales";
import { t } from "../lib/i18n";

/** The required reason step of a report: every reason, then Cancel. */
export function ReportReasons({
  targetLabel,
  pending,
  onPick,
  onCancel,
}: {
  targetLabel: string;
  pending: boolean;
  onPick: (reason: ReportReason) => void;
  onCancel: () => void;
}) {
  return (
    <View
      accessibilityLabel={t("safety.chooseAReasonToReport", { targetLabel })}
      style={{ gap: SPACE[8] }}
    >
      <T variant="meta" style={{ color: C.muted }}>
        {t("safety.whyAreYouReportingThis")}
      </T>
      {REPORT_REASONS.map((reason) => (
        <Button
          key={reason}
          title={reportReasonLabel(reason)}
          secondary
          loading={pending}
          onPress={() => onPick(reason)}
        />
      ))}
      <Button title={t("common.cancel")} secondary onPress={onCancel} />
    </View>
  );
}
