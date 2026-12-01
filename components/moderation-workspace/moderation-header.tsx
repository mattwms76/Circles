import { Pressable, View } from "react-native";
import { C, Icon, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";

export function ModerationHeader({
  onBack,
  selectedCaseId,
}: Pick<ModerationWorkspaceModel, "onBack" | "selectedCaseId">) {
  return (
    <View style={styles.screenHeader}>
      <InPageBackControl>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to circle"
          onPress={onBack}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressed,
          ]}
        >
          <Icon name="arrow-back" size={18} color={C.green} />
          <T style={styles.backText}>Back to circle</T>
        </Pressable>
      </InPageBackControl>
      {selectedCaseId !== null ? <T variant="eyebrow">CIRCLE CARE</T> : null}
    </View>
  );
}
