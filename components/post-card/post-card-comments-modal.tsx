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
import { TYPE } from "../../lib/ui-scales";
import { ContentActions } from "@/components/report-controls";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { identityTextStyle } from "../../hooks/post-card/shared";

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
      accessibilityLabel="Comments"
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
            backgroundColor: "#19201B88",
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
                paddingBottom: Math.max(20, insets.bottom + 12),
              }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
            >
              <View style={s.between}>
                <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                  The conversation
                </Heading>
                <IconButton
                  icon="close"
                  label="Close comments"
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
                      ? "Comments are unavailable."
                      : "We couldn’t load the comments."
                  }
                  text={
                    commentsAuthorityLost
                      ? "Your access could not be confirmed. Check access before reopening."
                      : "Check your connection and try again."
                  }
                  action={actionsAvailable ? "Try again" : undefined}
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
                  Be the first to say something kind.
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
                        </T>
                        <T variant="body" style={identityTextStyle}>
                          {comment.text}
                        </T>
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
                          message="We couldn’t load more comments. Try again."
                          tone="error"
                        />
                      )}
                      <Button
                        title="Load more comments"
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
              <View
                style={[
                  s.row,
                  {
                    gap: 10,
                    borderTopWidth: 1,
                    borderColor: C.border,
                    paddingTop: 15,
                  },
                ]}
              >
                <TextInput
                  value={commentText}
                  onChangeText={setCommentText}
                  editable={actionsAvailable && !isCommentSubmitting}
                  placeholder="Add to the conversation…"
                  placeholderTextColor={C.muted}
                  accessibilityLabel="Comment text"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 44,
                    paddingHorizontal: 12,
                    paddingVertical: 11,
                    backgroundColor: C.bg,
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
                      ? "Sending comment"
                      : commentText.trim()
                        ? "Send comment"
                        : "Enter a comment to send"
                  }
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
