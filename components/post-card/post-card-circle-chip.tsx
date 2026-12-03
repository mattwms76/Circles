import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable } from "react-native";
import { C, Icon, T } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";

export function PostCardCircleChip({
  actionBusy,
  actionsAvailable,
  post,
  router,
}: Pick<PostCardModel, "actionBusy" | "actionsAvailable" | "post" | "router">) {
  return (
    <>
      {post.circleName && (
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) router.push(`/circle/${post.circleId}`);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("feed.openCircle", {
            circleName: post.circleName,
          })}
          {...controlAccessibilityProps({
            disabled: actionBusy,
            busy: actionBusy,
          })}
          style={[
            {
              alignSelf: "flex-start",
              maxWidth: "90%",
              minWidth: 0,
              flexShrink: 1,
              marginHorizontal: 15,
              marginBottom: 13,
              paddingHorizontal: 10,
              paddingVertical: 4,
              minHeight: 44,
              borderRadius: 7,
              backgroundColor: C.sage,
              flexDirection: "row",
              gap: 5,
              alignItems: "center",
            },
            actionBusy && { opacity: 0.55 },
          ]}
        >
          <Icon name="ellipse-outline" size={11} color={C.green} />
          <T
            numberOfLines={2}
            ellipsizeMode="tail"
            style={{
              color: C.secondary,
              flexShrink: 1,
              fontSize: 12,
              lineHeight: 17,
              fontWeight: "600",
            }}
          >
            {post.circleName}
          </T>
        </Pressable>
      )}
    </>
  );
}
