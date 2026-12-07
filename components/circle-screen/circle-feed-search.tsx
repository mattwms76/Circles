import type { ReactNode } from "react";
import { useState } from "react";
import { View } from "react-native";

import { Button, C, Empty, Input, Loading, T } from "@/components/circles-ui";
import { PostCard } from "@/components/post-card";
import { trpc } from "@/lib/trpc";

import { useDebouncedValue } from "../../hooks/use-debounced-value";
import { t } from "../../lib/i18n";
import { SPACE } from "../../lib/ui-scales";

/**
 * Search box for a circle's moments. With no search typed it shows the circle's normal feed
 * (`children`); with one, it replaces the feed with matching moments.
 */
export function CircleFeedSearch({
  circleId,
  children,
}: {
  circleId: number;
  children: ReactNode;
}) {
  const [term, setTerm] = useState("");
  const search = useDebouncedValue(term.trim());
  const active = search.length > 0;
  const results = trpc.social.feedPage.useInfiniteQuery(
    { filter: "for-you", circleId, search, limit: 20 },
    {
      enabled: active,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const items = results.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <View style={{ gap: SPACE[12] }}>
      <Input
        value={term}
        onChangeText={setTerm}
        placeholder={t("circle.searchMoments")}
        label={t("circle.searchMoments")}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={120}
      />
      {!active ? (
        children
      ) : results.isLoading ? (
        <Loading />
      ) : results.isError ? (
        <Empty
          headingLevel={2}
          icon="search-outline"
          title={t("circle.searchFailed")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          actionLoading={results.isFetching}
          onAction={() => void results.refetch()}
        />
      ) : items.length === 0 ? (
        <Empty
          headingLevel={2}
          icon="search-outline"
          title={t("circle.noMomentsMatch")}
          text={t("circle.tryAnotherWord")}
        />
      ) : (
        <>
          {items.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}
          {results.hasNextPage ? (
            <Button
              title={t("circle.showMoreMoments")}
              secondary
              loading={results.isFetchingNextPage}
              onPress={() => void results.fetchNextPage()}
              style={{ alignSelf: "center" }}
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
          )}
        </>
      )}
    </View>
  );
}
