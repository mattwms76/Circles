import type { ReactNode } from "react";
import { useState } from "react";
import { View } from "react-native";

import { Button, C, Empty, Input, Loading, T } from "@/components/circles-ui";
import { PostCard } from "@/components/post-card";
import { trpc } from "@/lib/trpc";

import { useDebouncedValue } from "../hooks/use-debounced-value";
import { t } from "../lib/i18n";
import { SPACE } from "../lib/ui-scales";

/**
 * A search box for a list of moments (one circle's, your own, or your saved ones). With nothing
 * typed it shows the normal list (`children`); with a word, matching moments replace it.
 */
export function PostSearch({
  scope,
  placeholder,
  enabled = true,
  children,
}: {
  scope:
    | { filter: "for-you"; circleId: number }
    | { filter: "for-you"; authorId: number }
    | { filter: "saved" };
  placeholder: string;
  /** When false the list shows as it always did, with no search box. */
  enabled?: boolean;
  children: ReactNode;
}) {
  const [term, setTerm] = useState("");
  const search = useDebouncedValue(term.trim());
  const active = enabled && search.length > 0;
  const ownMoments = enabled && "authorId" in scope;
  const feedResults = trpc.social.feedPage.useInfiniteQuery(
    { ...scope, search, limit: 20 },
    {
      enabled: active && !ownMoments,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const ownResults = trpc.social.searchOwnPosts.useInfiniteQuery(
    { search, limit: 20 },
    {
      enabled: active && ownMoments,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const results = ownMoments ? ownResults : feedResults;
  const items = results.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <View style={{ gap: SPACE[12] }}>
      {enabled && (
        <Input
          value={term}
          onChangeText={setTerm}
          placeholder={placeholder}
          label={placeholder}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={120}
        />
      )}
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
