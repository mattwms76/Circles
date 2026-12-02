import { StatusMessage } from "@/components/status-message";
import { View } from "react-native";
import { Button } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";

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
            message={t("feed.commentsAndActionsAreUnavailableCheck")}
            tone="error"
          />
          <Button
            title={t("feed.checkCommentAccess")}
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
