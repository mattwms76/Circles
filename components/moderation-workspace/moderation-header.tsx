import { Pressable, View } from "react-native";
import { C, Icon, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationHeader({
  onBack,
  selectedCaseId,
}: Pick<ModerationWorkspaceModel, "onBack" | "selectedCaseId">) {
  return (
    <View style={styles.screenHeader}>
      <InPageBackControl>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("moderation.backToCircle")}
          onPress={onBack}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressed,
          ]}
        >
          <Icon name="arrow-back" size={18} color={C.green} />
          <T style={styles.backText}>{t("moderation.backToCircle")}</T>
        </Pressable>
      </InPageBackControl>
      {selectedCaseId !== null ? (
        <T variant="eyebrow">{t("moderation.circleCare")}</T>
      ) : null}
    </View>
  );
}
