import { View } from "react-native";
import { PostCard } from "@/components/post-card";
import { Heading, C, Icon, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationReportedPost({
  selected,
}: {
  selected: NonNullable<ModerationWorkspaceModel["selected"]>;
}) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        {t("moderation.currentMoment")}
      </Heading>
      {selected.post ? (
        <>
          <T
            accessibilityLabel={t("moderation.reportedMomentBy", {
              name: selected.post.author.name,
            })}
            style={styles.reportedAuthor}
          >
            {t("moderation.reportedMomentBy", {
              name: selected.post.author.name,
            })}
          </T>
          <PostCard post={selected.post} embedded />
        </>
      ) : (
        <View style={styles.unavailableTarget}>
          <Icon name="alert-circle-outline" size={22} color={C.muted} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.unavailableTitle}>
              {t("moderation.thisMomentIsUnavailable")}
            </T>
            <T style={styles.muted}>
              {t("moderation.youCanStillRecordAFinal")}
            </T>
          </View>
        </View>
      )}
    </View>
  );
}
