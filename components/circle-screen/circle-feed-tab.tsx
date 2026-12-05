import {
  requestFeedRefresh,
  requestNextFeedPage,
  resolveFeedPagingControls,
} from "../../lib/feed-ui-helpers";
import { PostCard } from "@/components/post-card";
import { Button, C, Empty, Loading, T } from "@/components/circles-ui";
import { CircleRetainedPageRecovery } from "../circle-retained-page-recovery";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";
import { liveScheduleCopy } from "../../lib/live-schedule-copy";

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
      {tab === "Feed" && group.joined && group.role !== "pending" && (
        <Button
          title={liveScheduleCopy("scheduleInCircle")}
          secondary
          icon="calendar-outline"
          onPress={() =>
            requireAuth(() =>
              router.push(`/live/schedule?circleId=${circleId}`),
            )
          }
        />
      )}
      {tab === "Feed" &&
        (group.privacy === "private" && !group.joined ? (
          <Empty
            headingLevel={2}
            icon="lock-closed-outline"
            title={t("circle.aLittleSpaceJustForMembers")}
            text={t("circle.requestToJoinThisCircleTo")}
          />
        ) : feedDisplayState.kind === "loading" ? (
          <Loading />
        ) : feedDisplayState.kind === "error" ? (
          <Empty
            headingLevel={2}
            icon="images-outline"
            title={t("circle.weCouldntLoadThisCirclesMoments")}
            text={t("common.checkYourConnectionAndTryAgain")}
            action={t("common.tryAgain")}
            actionLoading={feed.isFetching}
            onAction={() => requestFeedRefresh(feed)}
          />
        ) : feedDisplayState.kind === "empty" ? (
          <Empty
            headingLevel={2}
            icon="images-outline"
            title={t("circle.makeTheFirstConnection")}
            text={t("circle.shareAMomentWithTheCircle")}
            action={t("common.shareAMoment")}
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
                  title={t("circle.showMoreMoments")}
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
                  {t("circle.youveReachedTheEndOfThese2")}
                </T>
              ))}
          </>
        )}
    </>
  );
}
