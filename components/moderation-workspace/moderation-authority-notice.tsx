import { View } from "react-native";
import { Button, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";

export function ModerationAuthorityNotice({
  authorityLocked,
  refreshCurrentAuthority,
}: Pick<
  ModerationWorkspaceModel,
  "authorityLocked" | "refreshCurrentAuthority"
>) {
  return (
    <>
      {authorityLocked ? (
        <View accessibilityRole="alert" style={styles.authorityNotice}>
          <T style={styles.authorityNoticeTitle}>
            Your moderation access needs confirmation.
          </T>
          <T style={styles.muted}>
            Your reviewer note was cleared. Refresh your current permissions
            before taking another action.
          </T>
          <Button
            title="Refresh permissions"
            secondary
            onPress={() => void refreshCurrentAuthority()}
            style={{ alignSelf: "flex-start" }}
          />
        </View>
      ) : null}
    </>
  );
}
