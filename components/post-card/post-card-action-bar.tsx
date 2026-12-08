import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, Share, View } from "react-native";
import { C, Icon, IconButton, s, T } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { identityTextStyle } from "../../hooks/post-card/shared";
import { postShareMessage } from "../../lib/post-link";
import { t } from "../../lib/i18n";

export function PostCardActionBar({
  actionBusy,
  actionsAvailable,
  commentsOpen,
  compactCommentCount,
  compactLikeCount,
  like,
  likeCount,
  liked,
  notify,
  post,
  save,
  saved,
  setCommentsOpen,
  toggleLike,
  toggleSave,
  recordShare,
}: Pick<
  PostCardModel,
  | "actionBusy"
  | "actionsAvailable"
  | "commentsOpen"
  | "compactCommentCount"
  | "compactLikeCount"
  | "like"
  | "likeCount"
  | "liked"
  | "notify"
  | "post"
  | "save"
  | "saved"
  | "setCommentsOpen"
  | "toggleLike"
  | "toggleSave"
  | "recordShare"
>) {
  return (
    <View
      style={{
        paddingHorizontal: 15,
        paddingTop: 10,
        paddingBottom: 15,
        gap: 9,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Pressable
          disabled={actionBusy || like.isPending}
          onPress={toggleLike}
          accessibilityRole="button"
          accessibilityLabel={
            liked ? t("feed.unlikeMoment") : t("feed.likeMoment")
          }
          accessibilityValue={{
            text: t("feed.likeCountValue", { count: likeCount }),
          }}
          {...controlAccessibilityProps({
            disabled: actionBusy || like.isPending,
            busy: actionBusy || like.isPending,
            selected: liked,
          })}
          style={[
            s.row,
            {
              gap: 5,
              paddingVertical: 5,
              minWidth: 44,
              minHeight: 44,
              opacity: actionBusy || like.isPending ? 0.55 : 1,
            },
          ]}
        >
          <Icon
            name={liked ? "heart" : "heart-outline"}
            size={23}
            color={liked ? C.coral : C.ink}
          />
          <T style={{ fontSize: 12, fontWeight: "600" }}>{compactLikeCount}</T>
        </Pressable>
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) setCommentsOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("feed.openComments", { count: post.comments })}
          accessibilityValue={{
            text: t("feed.commentCountValue", { count: post.comments }),
          }}
          {...controlAccessibilityProps({
            disabled: actionBusy,
            busy: actionBusy,
            selected: commentsOpen,
          })}
          style={[
            s.row,
            {
              gap: 5,
              paddingVertical: 5,
              minWidth: 44,
              minHeight: 44,
              opacity: actionBusy ? 0.55 : 1,
            },
          ]}
        >
          <Icon name="chatbubble-outline" size={21} />
          <T style={{ fontSize: 12 }}>{compactCommentCount}</T>
        </Pressable>
        <IconButton
          icon="paper-plane-outline"
          size={20}
          onPress={async () => {
            if (!actionsAvailable) return;
            try {
              await Share.share({
                message: postShareMessage(post.author.name, post.text, post.id),
              });
              // Only count a share the person actually completed the sheet for.
              recordShare();
            } catch {
              notify(t("feed.sharingCouldNotOpen"), "error");
            }
          }}
          label={t("feed.shareMoment")}
          disabled={actionBusy}
          loading={actionBusy}
        />
        <IconButton
          icon={saved ? "bookmark" : "bookmark-outline"}
          color={saved ? C.coral : C.ink}
          size={20}
          onPress={toggleSave}
          label={saved ? t("feed.removeSavedPost") : t("feed.saveMoment")}
          disabled={actionBusy || save.isPending}
          loading={actionBusy || save.isPending}
        />
      </View>
      <T style={[{ fontSize: 14, lineHeight: 21 }, identityTextStyle]}>
        <T style={{ fontSize: 14, lineHeight: 21, fontWeight: "700" }}>
          {post.author.name.split(" ")[0]}{" "}
        </T>
        {post.text}
      </T>
      {post.comments > 0 && (
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) setCommentsOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("feed.openAllComments", {
            comments: post.comments,
          })}
          {...controlAccessibilityProps({
            disabled: actionBusy,
            busy: actionBusy,
          })}
          style={[
            {
              minWidth: 44,
              minHeight: 44,
              justifyContent: "center",
              alignSelf: "flex-start",
            },
            actionBusy && { opacity: 0.55 },
          ]}
        >
          <T style={{ fontSize: 12, color: C.muted }}>
            {t("feed.viewAllComments", { count: post.comments })}
          </T>
        </Pressable>
      )}
    </View>
  );
}
