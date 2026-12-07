import { View } from "react-native";
import { s } from "../circles-ui";
import { SPACE } from "../../lib/ui-scales";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { PostCardHeader } from "./post-card-header";
import { PostCardCircleChip } from "./post-card-circle-chip";
import { PostCardMedia } from "./post-card-media";
import { PostCardActionBar } from "./post-card-action-bar";
import { PostCardAccessNotice } from "./post-card-access-notice";
import { PostCardCommentsModal } from "./post-card-comments-modal";
import { PostCardMenuModal } from "./post-card-menu-modal";
import { PostEditModal } from "./post-edit-modal";

export function PostCardView({
  actionBusy,
  choosingReason,
  actionsAvailable,
  checkingCommentAccess,
  commentItems,
  commentText,
  comments,
  commentsAuthorityLost,
  commentsDisplayState,
  commentsOpen,
  compactCommentCount,
  compactLikeCount,
  embedded,
  insets,
  isCommentSubmitting,
  like,
  likeCount,
  liked,
  mediaAccessibilityLabel,
  editing,
  menu,
  menuBusy,
  notify,
  parentActionsAvailable,
  post,
  recheckCommentAccess,
  remove,
  removePost,
  report,
  router,
  save,
  saved,
  setCommentText,
  setCommentsOpen,
  setChoosingReason,
  setEditing,
  setMenu,
  submitComment,
  submitReport,
  toggleLike,
  toggleSave,
  recordShare,
  user,
}: Pick<
  PostCardModel,
  | "actionBusy"
  | "choosingReason"
  | "actionsAvailable"
  | "checkingCommentAccess"
  | "commentItems"
  | "commentText"
  | "comments"
  | "commentsAuthorityLost"
  | "commentsDisplayState"
  | "commentsOpen"
  | "compactCommentCount"
  | "compactLikeCount"
  | "embedded"
  | "insets"
  | "isCommentSubmitting"
  | "like"
  | "likeCount"
  | "liked"
  | "mediaAccessibilityLabel"
  | "editing"
  | "menu"
  | "menuBusy"
  | "notify"
  | "parentActionsAvailable"
  | "post"
  | "recheckCommentAccess"
  | "remove"
  | "removePost"
  | "report"
  | "router"
  | "setChoosingReason"
  | "setEditing"
  | "save"
  | "saved"
  | "setCommentText"
  | "setCommentsOpen"
  | "setMenu"
  | "submitComment"
  | "submitReport"
  | "toggleLike"
  | "toggleSave"
  | "recordShare"
  | "user"
>) {
  return (
    <View
      style={[
        s.card,
        { marginBottom: embedded ? 0 : SPACE[20], overflow: "hidden" },
      ]}
    >
      <PostCardHeader
        actionBusy={actionBusy}
        actionsAvailable={actionsAvailable}
        post={post}
        router={router}
        setMenu={setMenu}
      />
      <PostCardCircleChip
        actionBusy={actionBusy}
        actionsAvailable={actionsAvailable}
        post={post}
        router={router}
      />
      <PostCardMedia
        mediaAccessibilityLabel={mediaAccessibilityLabel}
        post={post}
      />
      <PostCardActionBar
        actionBusy={actionBusy}
        actionsAvailable={actionsAvailable}
        commentsOpen={commentsOpen}
        compactCommentCount={compactCommentCount}
        compactLikeCount={compactLikeCount}
        like={like}
        likeCount={likeCount}
        liked={liked}
        notify={notify}
        post={post}
        save={save}
        saved={saved}
        setCommentsOpen={setCommentsOpen}
        toggleLike={toggleLike}
        toggleSave={toggleSave}
        recordShare={recordShare}
      />
      <PostCardAccessNotice
        checkingCommentAccess={checkingCommentAccess}
        commentsAuthorityLost={commentsAuthorityLost}
        parentActionsAvailable={parentActionsAvailable}
        recheckCommentAccess={recheckCommentAccess}
      />
      <PostCardCommentsModal
        actionBusy={actionBusy}
        actionsAvailable={actionsAvailable}
        commentItems={commentItems}
        commentText={commentText}
        comments={comments}
        commentsAuthorityLost={commentsAuthorityLost}
        commentsDisplayState={commentsDisplayState}
        commentsOpen={commentsOpen}
        insets={insets}
        isCommentSubmitting={isCommentSubmitting}
        setCommentText={setCommentText}
        setCommentsOpen={setCommentsOpen}
        submitComment={submitComment}
        user={user}
      />
      {editing ? (
        <PostEditModal
          post={post}
          insets={insets}
          onClose={() => setEditing(false)}
          notify={notify}
        />
      ) : null}
      <PostCardMenuModal
        actionBusy={actionBusy}
        choosingReason={choosingReason}
        insets={insets}
        menu={menu}
        menuBusy={menuBusy}
        post={post}
        remove={remove}
        removePost={removePost}
        report={report}
        setChoosingReason={setChoosingReason}
        setEditing={setEditing}
        setMenu={setMenu}
        submitReport={submitReport}
        user={user}
      />
    </View>
  );
}
