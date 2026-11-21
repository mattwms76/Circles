import { trpc } from "@/lib/trpc";
import { MODERATION_PAGE_DEFAULT } from "@/shared/moderation";
import {
  resolveModerationDetailUiState,
  resolveModerationPagesUiState,
} from "@/lib/moderation-ui";
import type { useModerationBase } from "./use-moderation-base";

export function useModerationData(
  ctx: Pick<
    ReturnType<typeof useModerationBase>,
    "circleId" | "filter" | "scope" | "selectedCaseId" | "viewerId"
  >,
) {
  const { circleId, filter, scope, selectedCaseId, viewerId } = ctx;
  const queryEnabled =
    Number.isSafeInteger(circleId) &&
    circleId > 0 &&
    Number.isSafeInteger(viewerId) &&
    viewerId > 0;
  const queue = trpc.moderation.list.useInfiniteQuery(
    { circleId, viewerScope: viewerId, filter, limit: MODERATION_PAGE_DEFAULT },
    {
      enabled: queryEnabled,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const queueState = resolveModerationPagesUiState({
    pages: queue.data?.pages,
    scope,
    queryEnabled,
    isError: queue.isError,
    isFetchedAfterMount: queue.isFetchedAfterMount,
    isFetching: queue.isFetching,
  });
  const detailEnabled = queryEnabled && selectedCaseId !== null;
  const detail = trpc.moderation.detail.useQuery(
    {
      circleId,
      viewerScope: viewerId,
      caseId: selectedCaseId ?? 0,
    },
    {
      enabled: detailEnabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const detailState = resolveModerationDetailUiState({
    detail: detail.data,
    scope,
    caseId: selectedCaseId ?? 0,
    queryEnabled: detailEnabled,
    isError: detail.isError,
    isFetchedAfterMount: detail.isFetchedAfterMount,
    isFetching: detail.isFetching,
  });
  const resolve = trpc.moderation.resolve.useMutation();

  return { detail, detailState, queue, queueState, resolve };
}
