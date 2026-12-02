import {
  requestFeedRefresh,
  requestNextFeedPage,
  resolveFeedPagingControls,
} from "../../lib/feed-ui-helpers";
import { PostCard } from "@/components/post-card";
import { Button, C, Empty, Loading, T } from "@/components/circles-ui";
import { CircleRetainedPageRecovery } from "../circle-retained-page-recovery";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleFeedTab({
  circleId,
  feed,
  feedDisplayState,
  feedItems,
  group,
  requireAuth,
  router,
  tab,
}: Pick<
  CircleScreenModel,
  | "circleId"
  | "feed"
  | "feedDisplayState"
  | "feedItems"
  | "requireAuth"
  | "router"
  | "tab"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  return (
    <>
      {tab === "Feed" &&
        (group.privacy === "private" && !group.joined ? (
          <Empty
            headingLevel={2}
            icon="lock-closed-outline"
            title="A little space, just for members."
            text="Request to join this circle to see its moments and join the conversation."
          />
        ) : feedDisplayState.kind === "loading" ? (
          <Loading />
        ) : feedDisplayState.kind === "error" ? (
          <Empty
            headingLevel={2}
            icon="images-outline"
            title="We couldn’t load this circle’s moments."
            text="Check your connection and try again."
            action="Try again"
            actionLoading={feed.isFetching}
            onAction={() => requestFeedRefresh(feed)}
          />
        ) : feedDisplayState.kind === "empty" ? (
          <Empty
            headingLevel={2}
            icon="images-outline"
            title="Make the first connection."
            text="Share a moment with the circle and give people something to talk about."
            action="Share a moment"
            onAction={() =>
              requireAuth(() => router.push(`/create?circleId=${circleId}`))
            }
          />
        ) : (
          feedItems.map((post) => <PostCard key={post.id} post={post} />)
        ))}
      {tab === "Feed" &&
        (group.privacy === "public" || !!group.joined) &&
        feedDisplayState.kind === "content" && (
          <>
            <CircleRetainedPageRecovery
              displayState={feedDisplayState}
              itemName="moments"
              onRetryNextPage={() => requestNextFeedPage(feed)}
              onRefresh={() => requestFeedRefresh(feed)}
              pending={
                resolveFeedPagingControls({
                  displayState: feedDisplayState,
                  hasNextPage: feed.hasNextPage,
                  isFetching: feed.isFetching,
                  isFetchingNextPage: feed.isFetchingNextPage,
                }).retryPending
              }
            />
            {!feedDisplayState.showRetainedError &&
              (feed.hasNextPage ? (
                <Button
                  title="Show more moments"
                  secondary
                  loading={feed.isFetchingNextPage}
                  onPress={() => requestNextFeedPage(feed)}
                  style={{ alignSelf: "center", marginTop: 8 }}
                />
              ) : (
                <T
                  style={{
                    color: C.muted,
                    fontSize: 12,
                    textAlign: "center",
                    paddingVertical: 14,
                  }}
                >
                  You’ve reached the end of these moments.
                </T>
              ))}
          </>
        )}
    </>
  );
}
