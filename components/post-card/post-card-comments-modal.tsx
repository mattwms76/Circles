import { StatusMessage } from "@/components/status-message";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { UserAvatar } from "../user-avatar";
import {
  Heading,
  ago,
  Button,
  C,
  Empty,
  IconButton,
  Loading,
  s,
  T,
} from "../circles-ui";
import { SCRIM } from "../../lib/circles-theme";
import { TYPE } from "../../lib/ui-scales";
import { ContentActions } from "@/components/report-controls";
import { CommentEditControls } from "./comment-edit-controls";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { identityTextStyle } from "../../hooks/post-card/shared";
import { t } from "../../lib/i18n";

export function PostCardCommentsModal({
  actionBusy,
  actionsAvailable,
  commentItems,
  commentText,
  comments,
  commentsAuthorityLost,
  commentsDisplayState,
  commentsOpen,
  insets,
  isCommentSubmitting,
  setCommentText,
  setCommentsOpen,
  submitComment,
  user,
}: Pick<
  PostCardModel,
  | "actionBusy"
  | "actionsAvailable"
  | "commentItems"
  | "commentText"
  | "comments"
  | "commentsAuthorityLost"
  | "commentsDisplayState"
  | "commentsOpen"
  | "insets"
  | "isCommentSubmitting"
  | "setCommentText"
  | "setCommentsOpen"
  | "submitComment"
  | "user"
>) {
  return (
    <Modal
      accessibilityLabel={t("feed.comments")}
      visible={commentsOpen}
      transparent
      animationType="slide"
      onRequestClose={() => setCommentsOpen(false)}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: SCRIM,
            justifyContent: "flex-end",
            alignItems: "center",
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 570,
              backgroundColor: C.paper,
              borderTopLeftRadius: 25,
              borderTopRightRadius: 25,
              maxHeight: "85%",
              flexShrink: 1,
              minHeight: 0,
              overflow: "hidden",
            }}
          >
            <ScrollView
              showsHorizontalScrollIndicator={false}
              style={{ flexShrink: 1, minHeight: 0 }}
              contentContainerStyle={{
                gap: 16,
                paddingHorizontal: 20,
                paddingTop: 20,
                paddingBottom: 16,
              }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
            >
              <View style={s.between}>
                <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                  {t("feed.theConversation")}
                </Heading>
                <IconButton
                  icon="close"
                  label={t("feed.closeComments")}
                  onPress={() => setCommentsOpen(false)}
                />
              </View>
              {commentsDisplayState === "loading" ? (
                <Loading />
              ) : commentsDisplayState === "error" ? (
                <Empty
                  icon="chatbubble-ellipses-outline"
                  title={
                    commentsAuthorityLost
                      ? t("feed.commentsAreUnavailable")
                      : t("feed.weCouldntLoadTheComments")
                  }
                  text={
                    commentsAuthorityLost
                      ? t("feed.yourAccessCouldNotBeConfirmed")
                      : t("common.checkYourConnectionAndTryAgain")
                  }
                  action={actionsAvailable ? t("common.tryAgain") : undefined}
                  onAction={
                    actionsAvailable ? () => void comments.refetch() : undefined
                  }
                />
              ) : commentsDisplayState === "empty" ? (
                <T
                  style={{
                    color: C.muted,
                    paddingVertical: 30,
                    textAlign: "center",
                  }}
                >
                  {t("feed.beTheFirstToSaySomething")}
                </T>
              ) : (
                <View style={{ gap: 16 }}>
                  {commentItems.map((comment) => (
                    <View
                      key={comment.id}
                      style={[s.row, { alignItems: "flex-start", gap: 12 }]}
                    >
                      <UserAvatar
                        uri={comment.author.avatar}
                        name={comment.author.name}
                        size={30}
                        userId={comment.author.id}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T variant="bodyStrong" style={identityTextStyle}>
                          {comment.author.name}
                        </T>
                        <T
                          testID="comment-timestamp"
                          variant="meta"
                          style={{
                            color: C.secondary,
                            fontWeight: "400",
                            flexShrink: 0,
                          }}
                        >
                          {ago(comment.createdAt)}
                          {comment.edited ? t("feed.commentEditedMarker") : ""}
                        </T>
                        <T variant="body" style={identityTextStyle}>
                          {comment.text}
                        </T>
                        {!!user && user.id === comment.author.id && (
                          <CommentEditControls
                            commentId={comment.id}
                            initialText={comment.text}
                            onSaved={() => void comments.refetch()}
                          />
                        )}
                        {!!user && (
                          <ContentActions
                            targetType="comment"
                            targetId={comment.id}
                            own={user.id === comment.author.id}
                            onRemoved={() => void comments.refetch()}
                          />
                        )}
                      </View>
                    </View>
                  ))}
                  {comments.hasNextPage && (
                    <View style={{ alignItems: "center", gap: 8 }}>
                      {comments.isFetchNextPageError && (
                        <StatusMessage
                          message={t("feed.weCouldntLoadMoreCommentsTry")}
                          tone="error"
                        />
                      )}
                      <Button
                        title={t("feed.loadMoreComments")}
                        secondary
                        loading={comments.isFetchingNextPage}
                        disabled={
                          !actionsAvailable || comments.isFetchingNextPage
                        }
                        onPress={() => void comments.fetchNextPage()}
                      />
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
            <View
              style={[
                s.row,
                {
                  gap: 10,
                  borderTopWidth: 1,
                  borderColor: C.border,
                  paddingHorizontal: 20,
                  paddingTop: 15,
                  paddingBottom: Math.max(20, insets.bottom + 12),
                  backgroundColor: C.paper,
                },
              ]}
            >
              <TextInput
                value={commentText}
                onChangeText={setCommentText}
                editable={actionsAvailable && !isCommentSubmitting}
                placeholder={t("feed.addToTheConversation")}
                placeholderTextColor={C.muted}
                accessibilityLabel={t("feed.commentText")}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 44,
                  paddingHorizontal: 12,
                  paddingVertical: 11,
                  backgroundColor: C.bg,
                  borderWidth: 1,
                  borderColor: C.controlBorder,
                  borderRadius: 12,
                  ...TYPE.body,
                  color: C.ink,
                }}
              />
              <IconButton
                icon="arrow-up-circle"
                color={C.coral}
                size={32}
                disabled={
                  actionBusy || isCommentSubmitting || !commentText.trim()
                }
                loading={actionBusy || isCommentSubmitting}
                onPress={submitComment}
                label={
                  isCommentSubmitting
                    ? t("feed.sendingComment")
                    : commentText.trim()
                      ? t("feed.sendComment")
                      : t("feed.enterACommentToSend")
                }
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
