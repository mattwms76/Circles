import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, View } from "react-native";
import { UserAvatar } from "../user-avatar";
import { ago, C, Icon, IconButton, s, T } from "../circles-ui";
import { SPACE } from "../../lib/ui-scales";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { identityTextStyle } from "../../hooks/post-card/shared";
import { t } from "../../lib/i18n";

export function PostCardHeader({
  actionBusy,
  actionsAvailable,
  post,
  router,
  setMenu,
}: Pick<
  PostCardModel,
  "actionBusy" | "actionsAvailable" | "post" | "router" | "setMenu"
>) {
  return (
    <View
      testID="post-card-author-header"
      style={[
        s.between,
        { padding: SPACE[16], gap: SPACE[10], alignItems: "flex-start" },
      ]}
    >
      <Pressable
        disabled={actionBusy}
        onPress={() => {
          if (actionsAvailable) router.push(`/person/${post.author.id}`);
        }}
        accessibilityRole="button"
        accessibilityLabel={t("feed.openSProfile", { name: post.author.name })}
        {...controlAccessibilityProps({
          disabled: actionBusy,
          busy: actionBusy,
        })}
        style={[
          s.row,
          {
            gap: SPACE[10],
            flex: 1,
            minWidth: 0,
            maxWidth: "100%",
            minHeight: 44,
            alignItems: "flex-start",
          },
          actionBusy && { opacity: 0.55 },
        ]}
      >
        <UserAvatar
          uri={post.author.avatar}
          name={post.author.name}
          size={37}
          userId={post.author.id}
        />
        <View style={{ flex: 1, minWidth: 0, maxWidth: "100%" }}>
          <T
            testID="post-card-author-name"
            variant="bodyStrong"
            style={identityTextStyle}
          >
            {post.author.name}
          </T>
          <View style={[s.row, { gap: SPACE[6], flexWrap: "wrap" }]}>
            <Icon name="checkmark-circle" color={C.green} size={12} />
            <T variant="meta" style={{ color: C.secondary }}>
              {ago(post.createdAt)}
              {post.edited ? ` · ${t("feed.edited")}` : ""}
            </T>
          </View>
          <T variant="meta" style={[identityTextStyle, { color: C.secondary }]}>
            @{post.author.handle}
          </T>
        </View>
      </Pressable>
      <IconButton
        icon="ellipsis-horizontal"
        size={20}
        onPress={() => {
          if (actionsAvailable) setMenu(true);
        }}
        label={t("feed.momentOptions")}
        style={{ alignSelf: "flex-start", flexShrink: 0 }}
        disabled={actionBusy}
        loading={actionBusy}
      />
    </View>
  );
}
