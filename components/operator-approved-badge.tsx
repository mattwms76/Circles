import { View } from "react-native";
import { C, T } from "./circles-ui";
import { t } from "../lib/i18n";

export const OPERATOR_APPROVED_BADGE_MEANING =
  "Operator-approved badge. Not identity (KYC), email, age, or authentication verification; it grants no privileges.";

/** Render only a certified true source boolean; missing/false is not a badge. */
export function OperatorApprovedBadge({
  operatorVerified,
}: {
  operatorVerified?: boolean;
}) {
  if (operatorVerified !== true) return null;
  return (
    <View
      testID="operator-approved-badge"
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("profile.operatorApprovedBadgeMeaning")}
      style={{ alignSelf: "flex-start", gap: 4, maxWidth: "100%" }}
    >
      <T variant="meta" style={{ color: C.secondary, fontWeight: "700" }}>
        {t("profile.operatorApprovedBadge")}
      </T>
      <T variant="meta" style={{ color: C.muted, flexShrink: 1 }}>
        {t("profile.operatorApprovedBadgeDescription")}
      </T>
    </View>
  );
}
