import { StatusMessage } from "@/components/status-message";
import { View } from "react-native";
import { Button } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";

export function PostCardAccessNotice({
  checkingCommentAccess,
  commentsAuthorityLost,
  parentActionsAvailable,
  recheckCommentAccess,
}: Pick<
  PostCardModel,
  | "checkingCommentAccess"
  | "commentsAuthorityLost"
  | "parentActionsAvailable"
  | "recheckCommentAccess"
>) {
  return (
    <>
      {commentsAuthorityLost && (
        <View style={{ paddingHorizontal: 15, paddingBottom: 15, gap: 8 }}>
          <StatusMessage
            message="Comments and actions are unavailable. Check access to try again."
            tone="error"
          />
          <Button
            title="Check comment access"
            secondary
            disabled={!parentActionsAvailable || checkingCommentAccess}
            loading={checkingCommentAccess}
            onPress={recheckCommentAccess}
          />
        </View>
      )}
    </>
  );
}
