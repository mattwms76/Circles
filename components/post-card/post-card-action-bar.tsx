import { useState } from "react";
import {
  POST_REACTION_KINDS,
  POST_REACTION_LABELS,
  POST_REACTION_ICONS,
} from "../../lib/post-reactions";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, Share, View } from "react-native";
import { Button, C, Icon, IconButton, s, T } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";
import { d4Copy } from "../../lib/design-d4-copy";
import {
  d4CaptionOverflows,
  D4_CAPTION_PREVIEW_LINES,
} from "../../lib/design-d4-content-preview";

export function PostCardActionBar({
  actionBusy,
  actionsAvailable,
  commentsOpen,
  compactCommentCount,
  compactLikeCount,
  like,
  likeCount,
  liked,
  reactionKind,
  reactionCounts,
  selectReaction,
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
  | "reactionKind"
  | "reactionCounts"
  | "selectReaction"
  | "notify"
  | "post"
  | "save"
  | "saved"
  | "setCommentsOpen"
  | "toggleLike"
  | "toggleSave"
  | "recordShare"
>) {
  const [pickerOpen, setPickerOpen] = useState(false);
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
            text: reactionKind
              ? t("feed.reactionTotalSelected", {
                  count: likeCount,
                  kind: POST_REACTION_LABELS[reactionKind],
                })
              : t("feed.reactionTotal", { count: likeCount }),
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
            name={
              reactionKind ? POST_REACTION_ICONS[reactionKind] : "heart-outline"
            }
            size={23}
            color={liked ? C.coral : C.ink}
          />
          <T style={{ fontSize: 12, fontWeight: "600" }}>{compactLikeCount}</T>
        </Pressable>
        <IconButton
          icon="ellipsis-horizontal"
          label={t("feed.chooseReaction")}
          disabled={actionBusy || like.isPending}
          onPress={() => setPickerOpen((value) => !value)}
        />
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) setCommentsOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("feed.openComments", {
            comments: post.comments,
          })}
          accessibilityValue={{
            text: t("feed.commentsValue", { count: post.comments }),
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
                message: `${post.author.name} on Circles: ${post.text}${post.media ? `\n${post.media}` : ""}`,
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
      {pickerOpen && actionsAvailable && (
        <View
          accessibilityLabel={t("feed.reactionChoices")}
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
        >
          {POST_REACTION_KINDS.map((kind) => (
            <Button
              key={kind}
              title={`${POST_REACTION_LABELS[kind]} · ${reactionCounts[kind]}`}
              accessibilityLabel={t(
                reactionKind === kind
                  ? "feed.reactionChoiceSelected"
                  : "feed.reactionChoice",
                { kind: POST_REACTION_LABELS[kind] },
              )}
              secondary
              disabled={like.isPending}
              onPress={() => {
                selectReaction(kind);
                setPickerOpen(false);
              }}
            />
          ))}
          {liked && (
            <Button
              title={t("feed.removeReaction")}
              secondary
              disabled={like.isPending}
              onPress={() => {
                selectReaction(null);
                setPickerOpen(false);
              }}
            />
          )}
          <Button
            title={t("common.cancel")}
            secondary
            onPress={() => setPickerOpen(false)}
          />
        </View>
      )}
      <PostCaption key={`${post.id}:${post.text}`} post={post} />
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
            {t("feed.viewAllComments", { comments: post.comments })}
          </T>
        </Pressable>
      )}
    </View>
  );
}

function PostCaption({ post }: Pick<PostCardModel, "post">) {
  const [expanded, setExpanded] = useState(false);
  const [fullHeight, setFullHeight] = useState(0);
  const [previewHeight, setPreviewHeight] = useState(0);
  const needsDisclosure = d4CaptionOverflows(fullHeight, previewHeight);
  const caption = (
    <>
      <T style={{ fontSize: 14, lineHeight: 21, fontWeight: "700" }}>
        {post.author.name.split(" ")[0]}{" "}
      </T>
      {post.text}
    </>
  );
  return (
    <>
      <T
        testID="d4-caption"
        numberOfLines={
          expanded && needsDisclosure ? undefined : D4_CAPTION_PREVIEW_LINES
        }
        ellipsizeMode="tail"
        style={{ fontSize: 14, lineHeight: 21 }}
      >
        {caption}
      </T>
      {/* RN Web does not implement onTextLayout. Compare both actual layouts at
          the same width/font size on all platforms, including enlarged text.
          These off-flow probes are never exposed to accessibility or input. */}
      <View
        testID="d4-caption-measurement"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 15,
          right: 15,
          top: 0,
          opacity: 0,
          height: 0,
          overflow: "hidden",
        }}
      >
        <T
          testID="d4-caption-full-measure"
          accessible={false}
          onLayout={(event) => setFullHeight(event.nativeEvent.layout.height)}
          style={{ fontSize: 14, lineHeight: 21, flexShrink: 0 }}
        >
          {caption}
        </T>
        <T
          testID="d4-caption-preview-measure"
          accessible={false}
          numberOfLines={D4_CAPTION_PREVIEW_LINES}
          onLayout={(event) =>
            setPreviewHeight(event.nativeEvent.layout.height)
          }
          style={{ fontSize: 14, lineHeight: 21, flexShrink: 0 }}
        >
          {caption}
        </T>
      </View>
      {needsDisclosure && (
        <Button
          title={d4Copy(expanded ? "showLess" : "readMore")}
          accessibilityLabel={d4Copy(expanded ? "captionLess" : "captionMore", {
            name: post.author.name,
          })}
          expanded={expanded}
          secondary
          onPress={() => setExpanded((value) => !value)}
          style={{ alignSelf: "flex-start" }}
        />
      )}
    </>
  );
}
