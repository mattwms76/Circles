import { View } from "react-native";
import { circleManageActionTarget } from "@/lib/circle-layout";
import {
  createD28013ManagePostDisclosure,
  isCurrentD28013ManagePostDisclosure,
} from "@/lib/manage-post-disclosure";
import { Button, C, Empty, Loading, s, T } from "@/components/circles-ui";
import { CircleRetainedPageRecovery } from "../circle-retained-page-recovery";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleManagePosts({
  canManageCircleContents,
  circleActionScope,
  expandedManagePostDisclosure,
  feed,
  feedItems,
  getPendingManageAction,
  managePostsDisplayState,
  removeManagedPost,
  setExpandedManagePostDisclosure,
}: Pick<
  CircleScreenModel,
  | "canManageCircleContents"
  | "circleActionScope"
  | "expandedManagePostDisclosure"
  | "feed"
  | "feedItems"
  | "getPendingManageAction"
  | "managePostsDisplayState"
  | "removeManagedPost"
  | "setExpandedManagePostDisclosure"
>) {
  return (
    <>
      <T style={{ fontSize: 17, fontWeight: "700", marginTop: 8 }}>
        Moderate posts
      </T>
      {managePostsDisplayState.kind === "loading" ? (
        <Loading />
      ) : managePostsDisplayState.kind === "error" ? (
        <Empty
          headingLevel={2}
          icon="images-outline"
          title="We couldn’t load posts to moderate."
          text="Check your connection and try again."
          action="Try again"
          onAction={() => void feed.refetch()}
        />
      ) : managePostsDisplayState.kind === "empty" ? (
        <Empty
          headingLevel={2}
          icon="images-outline"
          title="No circle posts to moderate."
          text="Moments shared with this circle will appear here."
        />
      ) : (
        <View style={{ gap: 12 }}>
          {feedItems.map((post) => {
            const pendingAction = getPendingManageAction(
              circleManageActionTarget("post", post.id),
            );
            const deleteActionPending = pendingAction?.action === "delete-post";
            const isManagePostExpanded = isCurrentD28013ManagePostDisclosure({
              disclosure: expandedManagePostDisclosure,
              currentScope: circleActionScope,
              postId: post.id,
              canManage: canManageCircleContents,
            });

            return (
              <View key={post.id} style={[s.card, { padding: 14, gap: 10 }]}>
                <T
                  style={{
                    fontWeight: "600",
                    fontSize: 14,
                    lineHeight: 20,
                  }}
                >
                  {post.author.name}
                </T>
                <T
                  numberOfLines={isManagePostExpanded ? undefined : 2}
                  style={{
                    fontSize: 14,
                    lineHeight: 21,
                    color: C.muted,
                  }}
                >
                  {post.text}
                </T>
                <Button
                  title={
                    isManagePostExpanded ? "Show less" : "Read full moment"
                  }
                  secondary
                  disabled={!canManageCircleContents}
                  onPress={() => {
                    if (!canManageCircleContents) return;
                    setExpandedManagePostDisclosure((current) =>
                      isCurrentD28013ManagePostDisclosure({
                        disclosure: current,
                        currentScope: circleActionScope,
                        postId: post.id,
                        canManage: canManageCircleContents,
                      })
                        ? null
                        : createD28013ManagePostDisclosure(
                            circleActionScope,
                            post.id,
                          ),
                    );
                  }}
                />
                <Button
                  title={
                    deleteActionPending
                      ? "Removing post…"
                      : "Remove from circle"
                  }
                  secondary
                  icon="trash-outline"
                  loading={deleteActionPending}
                  disabled={!!pendingAction || !canManageCircleContents}
                  onPress={() => removeManagedPost(post)}
                />
              </View>
            );
          })}
          <CircleRetainedPageRecovery
            displayState={managePostsDisplayState}
            itemName="posts"
            onRetryNextPage={() => void feed.fetchNextPage()}
            onRefresh={() => void feed.refetch()}
          />
          {!managePostsDisplayState.showRetainedError && feed.hasNextPage && (
            <Button
              title="Show more moments"
              secondary
              loading={feed.isFetchingNextPage}
              onPress={() => void feed.fetchNextPage()}
              style={{ alignSelf: "center" }}
            />
          )}
        </View>
      )}
    </>
  );
}
