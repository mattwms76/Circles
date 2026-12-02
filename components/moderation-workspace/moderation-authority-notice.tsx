import { View } from "react-native";
import { Button, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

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
            {t("auth.yourModerationAccessNeedsConfirmation")}
          </T>
          <T style={styles.muted}>
            {t("auth.yourReviewerNoteWasClearedRefresh")}
          </T>
          <Button
            title={t("common.refreshPermissions")}
            secondary
            onPress={() => void refreshCurrentAuthority()}
            style={{ alignSelf: "flex-start" }}
          />
        </View>
      ) : null}
    </>
  );
}
