import { View } from "react-native";
import { PostCard } from "@/components/post-card";
import { Heading, C, Icon, s, T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";

export function ModerationReportedPost({
  selected,
}: {
  selected: NonNullable<ModerationWorkspaceModel["selected"]>;
}) {
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        Current moment
      </Heading>
      {selected.post ? (
        <>
          <T
            accessibilityLabel={`Reported moment by ${selected.post.author.name}`}
            style={styles.reportedAuthor}
          >
            Reported moment by {selected.post.author.name}
          </T>
          <PostCard post={selected.post} embedded />
        </>
      ) : (
        <View style={styles.unavailableTarget}>
          <Icon name="alert-circle-outline" size={22} color={C.muted} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.unavailableTitle}>This moment is unavailable.</T>
            <T style={styles.muted}>
              You can still record a final Keep or Remove decision for this
              case.
            </T>
          </View>
        </View>
      )}
    </View>
  );
}
