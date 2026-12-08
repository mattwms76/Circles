import { SPACE, TYPE } from "../../lib/ui-scales";
import { pruneFollowOverlayAgainstPeople } from "../../lib/follow-overlay";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  Pressable,
  ScrollView,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { Image } from "@/components/media-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { listenForDiscoverSearchFocus } from "../../lib/search-shortcut";

import { useCircles } from "@/hooks/circles-context";
import { d28005PeopleRowActionLayout } from "../../lib/people-row";
import {
  batch3AccountResourceScope,
  createBatch3AccountResourceSingleFlight,
  isCurrentBatch3AccountResourceOperation,
  type Batch3AccountResourceOperation,
} from "@/lib/batch3-account-resource-scope";
import { resolvePagedDisplayState } from "../../lib/paged-display";
import { isA26CurrentActorProfile } from "../../lib/directory-ui";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import { invalidateProfileViews } from "@/lib/source-query-invalidation";
import {
  getBoundedLoadedCollection,
  UI_COLLECTION_PAGE_SIZE,
} from "@/lib/feed-ui-helpers";
import { AppShell } from "@/components/app-shell";
import { CircleCard } from "@/components/circle-card";
import { PostCard } from "@/components/post-card";
import { VirtualList } from "../../components/virtual-list";
import { StatusMessage } from "@/components/status-message";
import { UserAvatar } from "@/components/user-avatar";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  Pill,
  s,
  T,
} from "@/components/circles-ui";
import { useDiscoverScreenInstanceData } from "../../hooks/server/use-discover-screen-instance-data";
import { t } from "../../lib/i18n";
import { tabLabel } from "../../lib/i18n/labels";
import {
  CollectionFooter,
  RetainedPagedError,
} from "../../components/discover/discover-collection-controls";
import { useLocale } from "../../lib/i18n/use-locale";

type ScopedFollowValues = { scope: string; values: Record<number, boolean> };
type ScopedFollowPending = { scope: string; ids: Set<number> };
type ScopedFollowError = { scope: string; personId: number; message: string };

export default function DiscoverScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { user } = useCircles();
  const discoverScope = batch3AccountResourceScope(user?.id, "discover");

  return <DiscoverScreenInstance key={discoverScope ?? "guest:discover"} />;
}

function DiscoverScreenInstance() {
  const router = useRouter();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const searchInput = useRef<TextInputInstance>(null);
  useFocusEffect(
    useCallback(() => {
      if (focus === "search") searchInput.current?.focus();
    }, [focus]),
  );
  useEffect(() => {
    const focusSearch = () => searchInput.current?.focus();
    return listenForDiscoverSearchFocus(focusSearch);
  }, []);
  const { user, requireAuth, notify } = useCircles();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("For you");
  const [peopleRowWidth, setPeopleRowWidth] = useState<number | null>(null);
  const peopleActionLayout = d28005PeopleRowActionLayout(peopleRowWidth);
  const [livesVisibleCount, setLivesVisibleCount] = useState(
    UI_COLLECTION_PAGE_SIZE,
  );
  const [followingByPersonId, setFollowingByPersonId] =
    useState<ScopedFollowValues | null>(null);
  const [pendingFollow, setPendingFollow] =
    useState<ScopedFollowPending | null>(null);
  const [followError, setFollowError] = useState<ScopedFollowError | null>(
    null,
  );
  const discoverScope = batch3AccountResourceScope(user?.id, "discover");
  const mountedScope = useRef<Batch3AccountResourceOperation | null>(null);
  const scopeGeneration = useRef(0);
  const followFlight = useRef(createBatch3AccountResourceSingleFlight());
  useEffect(() => {
    if (!discoverScope) {
      mountedScope.current = null;
      return;
    }

    const operation = {
      scope: discoverScope,
      generation: scopeGeneration.current + 1,
    };
    scopeGeneration.current = operation.generation;
    mountedScope.current = operation;

    return () => {
      if (
        isCurrentBatch3AccountResourceOperation(mountedScope.current, operation)
      ) {
        mountedScope.current = null;
      }
    };
  }, [discoverScope]);
  const isCurrentDiscoverScope = (
    capturedScope: Batch3AccountResourceOperation,
  ) =>
    isCurrentBatch3AccountResourceOperation(
      mountedScope.current,
      capturedScope,
    );
  const { people, circles, feed, lives, peopleSuggestions, utils, follow } =
    useDiscoverScreenInstanceData({
      search,
      suggestionsEnabled: !!user,
    });
  const changeSearch = (value: string) => {
    setSearch(value);
    setLivesVisibleCount(UI_COLLECTION_PAGE_SIZE);
  };
  const changeTab = (value: string) => {
    setTab(value);
    setLivesVisibleCount(UI_COLLECTION_PAGE_SIZE);
  };
  const peopleItems = people.data?.pages.flatMap((page) => page.items) ?? [];
  const suggestionItems = peopleSuggestions.data ?? [];
  const suggestionsDisplayState = resolveFnd001QueryDisplayState({
    isLoading: peopleSuggestions.isLoading,
    isError: peopleSuggestions.isError,
    hasContent: suggestionItems.length > 0,
  });
  const showPeopleSuggestions =
    !!user &&
    !search.trim() &&
    (tab === "For you" || tab === "People");
  // The follow overlay exists to render a just-applied local change ahead of the
  // server. Once fresh people data arrives it must not shadow server truth: drop
  // every overlay entry that now agrees with the refetched row, so follow state
  // changed elsewhere (e.g. from a profile page) is not stuck as stale UI here.
  // Entries that disagree with the fresh row are kept until the next refetch:
  // the row may predate the just-applied mutation. Keep pruning derived so this
  // synchronization does not trigger a second state update and render.
  const prunedFollowingByPersonId = useMemo(() => {
    if (
      !followingByPersonId ||
      followingByPersonId.scope !== discoverScope ||
      !people.data
    ) {
      return followingByPersonId;
    }
    return pruneFollowOverlayAgainstPeople(
      followingByPersonId,
      people.data.pages.flatMap((page) => page.items),
    );
  }, [followingByPersonId, discoverScope, people.data]);
  const circleItems = circles.data?.pages.flatMap((page) => page.items) ?? [];
  const feedItems = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const peopleDisplayState = resolvePagedDisplayState({
    isLoading: people.isLoading,
    isError: people.isError,
    hasContent: peopleItems.length > 0 || !!people.hasNextPage,
    isFetchingNextPage: people.isFetchingNextPage,
    isFetchNextPageError: people.isFetchNextPageError,
    isRefetchError: people.isRefetchError,
    error: people.error,
  });
  const circlesDisplayState = resolvePagedDisplayState({
    isLoading: circles.isLoading,
    isError: circles.isError,
    hasContent: circleItems.length > 0 || !!circles.hasNextPage,
    isFetchingNextPage: circles.isFetchingNextPage,
    isFetchNextPageError: circles.isFetchNextPageError,
    isRefetchError: circles.isRefetchError,
    error: circles.error,
  });
  const livesDisplayState = resolveFnd001QueryDisplayState({
    isLoading: lives.isLoading,
    isError: lives.isError,
    hasContent: !!lives.data?.length,
  });
  const feedDisplayState = resolvePagedDisplayState({
    isLoading: feed.isLoading,
    isError: feed.isError,
    hasContent: feedItems.length > 0 || !!feed.hasNextPage,
    isFetchingNextPage: feed.isFetchingNextPage,
    isFetchNextPageError: feed.isFetchNextPageError,
    isRefetchError: feed.isRefetchError,
    error: feed.error,
  });
  const livesPage = getBoundedLoadedCollection(lives.data, livesVisibleCount);
  const isRouteFollowPending =
    pendingFollow?.scope === discoverScope && pendingFollow.ids.size > 0;
  const requestFollow = (personId: number, currentlyFollowing: boolean) => {
    requireAuth(() => {
      if (isA26CurrentActorProfile(user?.id, personId)) {
        router.push("/profile");
        return;
      }
      const capturedScope = mountedScope.current;
      if (
        !capturedScope ||
        capturedScope.scope !== discoverScope ||
        !followFlight.current.start(capturedScope)
      ) {
        return;
      }
      setPendingFollow((current) => {
        const ids = new Set<number>(
          current?.scope === capturedScope.scope ? current.ids : [],
        );
        ids.add(personId);
        return { scope: capturedScope.scope, ids };
      });
      setFollowError((current) =>
        current?.scope === capturedScope.scope && current.personId === personId
          ? null
          : current,
      );
      follow.mutate(
        { userId: personId, following: !currentlyFollowing },
        {
          onSuccess: (result) => {
            followFlight.current.finish(capturedScope);
            if (!isCurrentDiscoverScope(capturedScope)) return;
            setFollowingByPersonId((current) => ({
              scope: capturedScope.scope,
              values: {
                ...(current?.scope === capturedScope.scope
                  ? current.values
                  : {}),
                [personId]: result.following,
              },
            }));
            setPendingFollow((current) => {
              if (current?.scope !== capturedScope.scope) return current;
              const ids = new Set<number>(current.ids);
              ids.delete(personId);
              return { scope: capturedScope.scope, ids };
            });
            void invalidateProfileViews(utils);
            void utils.social.peopleSuggestions.invalidate();
            notify(t("discover.yourConnectionsHaveBeenUpdated"), "success");
          },
          onError: () => {
            followFlight.current.finish(capturedScope);
            if (!isCurrentDiscoverScope(capturedScope)) return;
            const message = t("discover.weCouldntUpdateThisConnectionCheck");
            setPendingFollow((current) => {
              if (current?.scope !== capturedScope.scope) return current;
              const ids = new Set<number>(current.ids);
              ids.delete(personId);
              return { scope: capturedScope.scope, ids };
            });
            setFollowError({
              scope: capturedScope.scope,
              personId,
              message,
            });
            notify(message, "error");
          },
        },
      );
    });
  };
  const contentWidth = {
    width: "100%" as const,
    maxWidth: 680,
    alignSelf: "flex-start" as const,
  };
  return (
    <AppShell
      onRefresh={() =>
        Promise.allSettled([
          people.refetch(),
          circles.refetch(),
          feed.refetch(),
          lives.refetch(),
          ...(user ? [peopleSuggestions.refetch()] : []),
        ])
      }
    >
      <View style={[contentWidth, { gap: 19 }]}>
        <T style={s.eyebrow}>{t("discover.followYourCuriosity")}</T>
        <Heading style={s.title}>{t("discover.theresMoreOutThere")}</Heading>
        <View
          style={[
            s.row,
            {
              gap: 10,
              backgroundColor: C.paper,
              borderWidth: 1,
              borderColor: C.controlBorder,
              borderRadius: 13,
              paddingHorizontal: 15,
            },
          ]}
        >
          <Icon name="search-outline" size={19} color={C.secondary} />
          <TextInput
            ref={searchInput}
            testID="discover-search"
            placeholder={t("discover.peoplePassionsPlaces")}
            value={search}
            onChangeText={changeSearch}
            maxLength={80}
            accessibilityLabel={t("discover.searchPeopleCirclesMomentsAndLive")}
            placeholderTextColor={C.secondary}
            style={{
              flex: 1,
              minWidth: 0,
              paddingVertical: SPACE[16],
              ...TYPE.body,
              color: C.ink,
            }}
          />
          {!!search && (
            <IconButton
              icon="close-circle"
              size={18}
              color={C.secondary}
              label={t("discover.clearSearch")}
              onPress={() => changeSearch("")}
            />
          )}
        </View>
        <ScrollView
          showsVerticalScrollIndicator={false}
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={t("discover.discoverCategories")}
          accessibilityHint={t("discover.swipeSidewaysToBrowseAllDiscover")}
          contentContainerStyle={{ gap: 8, paddingRight: 20 }}
        >
          {["For you", "People", "Circles", "Posts", "Live"].map((item) => (
            <Pill
              title={item === "Posts" ? t("common.moments") : tabLabel(item)}
              key={item}
              selected={tab === item}
              onPress={() => changeTab(item)}
            />
          ))}
        </ScrollView>
      </View>
      {showPeopleSuggestions && (
        <View style={[contentWidth, { marginTop: 25, gap: 15 }]}>
          <View
            style={[
              s.between,
              { gap: 8, flexWrap: "wrap", alignItems: "flex-start" },
            ]}
          >
            <Heading
              level={2}
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{
                fontSize: 17,
                fontWeight: "700",
                flex: 1,
                minWidth: 0,
              }}
            >
              {t("discover.peopleYouMayKnow")}
            </Heading>
            <T
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{
                fontSize: 12,
                lineHeight: 18,
                color: C.secondary,
                flexShrink: 1,
                minWidth: 0,
              }}
            >
              {t("discover.basedOnYourConnections")}
            </T>
          </View>
          {suggestionsDisplayState === "loading" ? (
            <Loading />
          ) : suggestionsDisplayState === "error" ? (
            <Empty
              headingLevel={2}
              icon="people-outline"
              title={t("discover.weCouldntLoadPeopleSuggestions")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void peopleSuggestions.refetch()}
            />
          ) : suggestionsDisplayState === "empty" ? (
            <Empty
              headingLevel={2}
              title={t("discover.noPeopleSuggestionsYet")}
              text={t("discover.followMorePeopleToSeeSuggestions")}
            />
          ) : (
            suggestionItems.map((suggestion) => {
              const person = suggestion.profile;
              const isOwnProfile = isA26CurrentActorProfile(
                user?.id,
                person.id,
              );
              const isFollowing =
                (prunedFollowingByPersonId?.scope === discoverScope
                  ? prunedFollowingByPersonId.values[person.id]
                  : undefined) ??
                person.isFollowing ??
                false;
              const isFollowPending =
                pendingFollow?.scope === discoverScope &&
                pendingFollow.ids.has(person.id);
              const isFollowBlocked = isRouteFollowPending && !isFollowPending;
              const followAction = isFollowing
                ? t("discover.unfollow")
                : t("discover.follow");
              const followTitle = isFollowPending
                ? t("discover.updating")
                : isFollowBlocked
                  ? t("discover.pleaseWait")
                  : isFollowing
                    ? t("common.following")
                    : t("discover.follow");
              const followAccessibilityLabel = isFollowPending
                ? t("discover.updatingConnectionWith", { name: person.name })
                : isFollowBlocked
                  ? t("discover.unavailableWhileAnotherConnectionIsUpdating", {
                      followAction,
                      name: person.name,
                    })
                  : `${followAction} ${person.name}`;
              const followErrorText =
                followError?.scope === discoverScope &&
                followError.personId === person.id
                  ? followError.message
                  : null;
              return (
                <View
                  key={`suggestion:${person.id}`}
                  style={[
                    s.row,
                    {
                      flexDirection:
                        peopleActionLayout === "full-width" ? "column" : "row",
                      alignItems:
                        peopleActionLayout === "full-width"
                          ? "stretch"
                          : "center",
                      padding: SPACE[14],
                      gap: SPACE[12],
                      backgroundColor: C.paper,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: C.border,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => router.push(`/person/${person.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={t("discover.viewSProfile", {
                      name: person.name,
                    })}
                    style={{
                      flexGrow: peopleActionLayout === "full-width" ? 0 : 1,
                      flexShrink: 1,
                      width:
                        peopleActionLayout === "full-width"
                          ? "100%"
                          : undefined,
                      minWidth: 0,
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: SPACE[12],
                    }}
                  >
                    <UserAvatar
                      uri={person.avatar}
                      name={person.name}
                      size={48}
                      userId={person.id}
                    />
                    <View
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 44,
                        justifyContent: "center",
                      }}
                    >
                      <T variant="bodyStrong">{person.name}</T>
                      <T variant="meta" style={{ color: C.secondary }}>
                        @{person.handle}
                      </T>
                      <T variant="meta" style={{ color: C.secondary }}>
                        {t("discover.mutualConnections", {
                          count: suggestion.mutualFollows,
                        })}
                      </T>
                      {followErrorText && (
                        <T
                          accessibilityRole="alert"
                          style={{
                            color: C.secondary,
                            fontSize: 12,
                            lineHeight: 18,
                          }}
                        >
                          {t("discover.tryAgainWhenYoureReady", {
                            followErrorText,
                          })}
                        </T>
                      )}
                    </View>
                  </Pressable>
                  {isOwnProfile ? (
                    <Button
                      title={t("common.yourProfile")}
                      accessibilityLabel={t("discover.openYourProfile")}
                      secondary
                      onPress={() => router.push("/profile")}
                      style={{
                        paddingHorizontal: 11,
                        borderRadius: 9,
                        alignSelf:
                          peopleActionLayout === "full-width"
                            ? "stretch"
                            : undefined,
                      }}
                    />
                  ) : (
                    <Button
                      title={followTitle}
                      accessibilityLabel={followAccessibilityLabel}
                      secondary={isFollowing}
                      loading={isFollowPending}
                      disabled={isFollowPending || isFollowBlocked}
                      onPress={() => requestFollow(person.id, !!isFollowing)}
                      style={{
                        paddingHorizontal: 11,
                        borderRadius: 9,
                        alignSelf:
                          peopleActionLayout === "full-width"
                            ? "stretch"
                            : undefined,
                      }}
                    />
                  )}
                </View>
              );
            })
          )}
        </View>
      )}
      {(tab === "For you" || tab === "People") && (
        <View style={[contentWidth, { marginTop: 25, gap: 15 }]}>
          <View
            style={[
              s.between,
              { gap: 8, flexWrap: "wrap", alignItems: "flex-start" },
            ]}
          >
            <Heading
              level={2}
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{
                fontSize: 17,
                fontWeight: "700",
                flex: 1,
                minWidth: 0,
              }}
            >
              {t("discover.peopleToKnow")}
            </Heading>
            <T
              numberOfLines={2}
              ellipsizeMode="tail"
              style={{
                fontSize: 12,
                lineHeight: 18,
                color: C.secondary,
                flexShrink: 1,
                minWidth: 0,
              }}
            >
              {t("discover.makeAConnection")}
            </T>
          </View>
          {isRouteFollowPending && (
            <StatusMessage
              testID="discover-follow-flight-status"
              tone="info"
              message={t("discover.updatingAConnectionOtherFollowActions")}
              style={{ fontSize: 12, lineHeight: 18 }}
            />
          )}
          {peopleDisplayState.kind === "loading" ? (
            <Loading />
          ) : peopleDisplayState.kind === "error" ? (
            <Empty
              headingLevel={2}
              icon="people-outline"
              title={t("discover.weCouldntLoadPeopleToKnow")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void people.refetch()}
            />
          ) : peopleDisplayState.kind === "empty" ? (
            <Empty
              headingLevel={2}
              title={t("discover.noPeopleFound")}
              text={t("discover.tryAnotherNameOrHandle")}
            />
          ) : (
            peopleItems.map((person) => {
              const isOwnProfile = isA26CurrentActorProfile(
                user?.id,
                person.id,
              );
              const isFollowing =
                (prunedFollowingByPersonId?.scope === discoverScope
                  ? prunedFollowingByPersonId.values[person.id]
                  : undefined) ?? person.isFollowing;
              const isFollowPending =
                pendingFollow?.scope === discoverScope &&
                pendingFollow.ids.has(person.id);
              const isFollowBlocked = isRouteFollowPending && !isFollowPending;
              const followAction = isFollowing
                ? t("discover.unfollow")
                : t("discover.follow");
              const followTitle = isFollowPending
                ? t("discover.updating")
                : isFollowBlocked
                  ? t("discover.pleaseWait")
                  : isFollowing
                    ? t("common.following")
                    : t("discover.follow");
              const followAccessibilityLabel = isFollowPending
                ? t("discover.updatingConnectionWith", { name: person.name })
                : isFollowBlocked
                  ? t("discover.unavailableWhileAnotherConnectionIsUpdating", {
                      followAction,
                      name: person.name,
                    })
                  : `${followAction} ${person.name}`;
              const followErrorText =
                followError?.scope === discoverScope &&
                followError.personId === person.id
                  ? followError.message
                  : null;
              return (
                <View
                  key={person.id}
                  onLayout={(event) => {
                    const nextWidth = event.nativeEvent.layout.width;
                    setPeopleRowWidth((current) =>
                      current === nextWidth ? current : nextWidth,
                    );
                  }}
                  style={[
                    s.row,
                    {
                      flexDirection:
                        peopleActionLayout === "full-width" ? "column" : "row",
                      alignItems:
                        peopleActionLayout === "full-width"
                          ? "stretch"
                          : "center",
                      padding: SPACE[14],
                      gap: SPACE[12],
                      backgroundColor: C.paper,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: C.border,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => router.push(`/person/${person.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={t("discover.viewSProfile", {
                      name: person.name,
                    })}
                    style={{
                      flexGrow: peopleActionLayout === "full-width" ? 0 : 1,
                      flexShrink: 1,
                      width:
                        peopleActionLayout === "full-width"
                          ? "100%"
                          : undefined,
                      minWidth: 0,
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: SPACE[12],
                    }}
                  >
                    <UserAvatar
                      uri={person.avatar}
                      name={person.name}
                      size={48}
                      userId={person.id}
                    />
                    <View
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 44,
                        justifyContent: "center",
                      }}
                    >
                      <T variant="bodyStrong">{person.name}</T>
                      <T variant="meta" style={{ color: C.secondary }}>
                        @{person.handle}
                      </T>
                      <T
                        numberOfLines={2}
                        variant="body"
                        style={{ color: C.secondary }}
                      >
                        {person.bio}
                      </T>
                      {followErrorText && (
                        <T
                          accessibilityRole="alert"
                          style={{
                            color: C.secondary,
                            fontSize: 12,
                            lineHeight: 18,
                          }}
                        >
                          {t("discover.tryAgainWhenYoureReady", {
                            followErrorText,
                          })}
                        </T>
                      )}
                    </View>
                  </Pressable>
                  {isOwnProfile ? (
                    <Button
                      title={t("common.yourProfile")}
                      accessibilityLabel={t("discover.openYourProfile")}
                      secondary
                      onPress={() => router.push("/profile")}
                      style={{
                        paddingHorizontal: 11,
                        borderRadius: 9,
                        alignSelf:
                          peopleActionLayout === "full-width"
                            ? "stretch"
                            : undefined,
                      }}
                    />
                  ) : (
                    <Button
                      title={followTitle}
                      accessibilityLabel={followAccessibilityLabel}
                      secondary={isFollowing}
                      loading={isFollowPending}
                      disabled={isFollowPending || isFollowBlocked}
                      onPress={() => requestFollow(person.id, !!isFollowing)}
                      style={{
                        paddingHorizontal: 11,
                        borderRadius: 9,
                        alignSelf:
                          peopleActionLayout === "full-width"
                            ? "stretch"
                            : undefined,
                      }}
                    />
                  )}
                </View>
              );
            })
          )}
          {peopleDisplayState.kind === "content" &&
            peopleDisplayState.showRetainedError &&
            peopleDisplayState.retryMode && (
              <RetainedPagedError
                itemLabel={t("discover.itemPeople")}
                retryMode={peopleDisplayState.retryMode}
                onRetry={() => {
                  if (peopleDisplayState.retryMode === "next") {
                    void people.fetchNextPage();
                    return;
                  }
                  void people.refetch();
                }}
              />
            )}
          {peopleDisplayState.kind === "content" && (
            <CollectionFooter
              itemLabel={t("discover.itemPeople")}
              canAppend={!!people.hasNextPage}
              endState={people.hasNextPage ? "more-loaded" : "end"}
              onAppend={() => void people.fetchNextPage()}
              isLoading={people.isFetchingNextPage}
            />
          )}
        </View>
      )}
      {(tab === "For you" || tab === "Circles") && (
        <View style={[contentWidth, { marginTop: 27 }]}>
          <Heading
            level={2}
            style={{ fontSize: 17, fontWeight: "700", marginBottom: 16 }}
          >
            {t("discover.aCircleForYourThing")}
          </Heading>
          {circlesDisplayState.kind === "loading" ? (
            <Loading />
          ) : circlesDisplayState.kind === "error" ? (
            <Empty
              headingLevel={2}
              icon="ellipse-outline"
              title={t("discover.weCouldntLoadCircles")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void circles.refetch()}
            />
          ) : circlesDisplayState.kind === "empty" ? (
            <Empty
              headingLevel={2}
              title={t("discover.noCirclesFound")}
              text={t("discover.aNewPassionDeservesANew")}
            />
          ) : (
            circleItems
              .slice(0, tab === "For you" ? 2 : undefined)
              .map((circle) => <CircleCard key={circle.id} circle={circle} />)
          )}
          {circlesDisplayState.kind === "content" &&
            circlesDisplayState.showRetainedError &&
            circlesDisplayState.retryMode && (
              <RetainedPagedError
                itemLabel={t("discover.itemCircles")}
                retryMode={circlesDisplayState.retryMode}
                onRetry={() => {
                  if (circlesDisplayState.retryMode === "next") {
                    void circles.fetchNextPage();
                    return;
                  }
                  void circles.refetch();
                }}
              />
            )}
          {circlesDisplayState.kind === "content" && tab === "Circles" && (
            <CollectionFooter
              itemLabel={t("discover.itemCircles")}
              canAppend={!!circles.hasNextPage}
              endState={circles.hasNextPage ? "more-loaded" : "end"}
              onAppend={() => void circles.fetchNextPage()}
              isLoading={circles.isFetchingNextPage}
            />
          )}
        </View>
      )}
      {tab === "Posts" && (
        <View style={[contentWidth, { marginTop: 24 }]}>
          {feedDisplayState.kind === "loading" ? (
            <Loading />
          ) : feedDisplayState.kind === "error" ? (
            <Empty
              headingLevel={2}
              icon="images-outline"
              title={t("discover.weCouldntLoadMoments")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void feed.refetch()}
            />
          ) : feedDisplayState.kind === "empty" ? (
            <Empty
              headingLevel={2}
              title={t("discover.noMomentsFound")}
              text={t("discover.tryAnotherWordOrExploreA")}
            />
          ) : (
            <VirtualList
              data={feedItems}
              keyExtractor={(post) => String(post.id)}
              renderItem={(post) => <PostCard key={post.id} post={post} />}
            />
          )}
          {feedDisplayState.kind === "content" &&
            feedDisplayState.showRetainedError &&
            feedDisplayState.retryMode && (
              <RetainedPagedError
                itemLabel={t("discover.itemMoments")}
                retryMode={feedDisplayState.retryMode}
                onRetry={() => {
                  if (feedDisplayState.retryMode === "next") {
                    void feed.fetchNextPage();
                    return;
                  }
                  void feed.refetch();
                }}
              />
            )}
          {feedDisplayState.kind === "content" && (
            <CollectionFooter
              itemLabel={t("discover.itemMoments")}
              canAppend={!!feed.hasNextPage}
              endState={feed.hasNextPage ? "more-loaded" : "end"}
              onAppend={() => void feed.fetchNextPage()}
              isLoading={feed.isFetchingNextPage}
            />
          )}
        </View>
      )}
      {tab === "Live" && (
        <View style={[contentWidth, { marginTop: 25 }]}>
          {livesDisplayState === "loading" ? (
            <Loading />
          ) : livesDisplayState === "error" ? (
            <Empty
              headingLevel={2}
              icon="radio-outline"
              title={t("discover.weCouldntLoadLiveMoments")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void lives.refetch()}
            />
          ) : livesDisplayState === "content" ? (
            livesPage.items.map((live) => (
              <Pressable
                key={live.id}
                onPress={() => router.push(`/live/${live.id}`)}
                accessibilityRole="button"
                accessibilityLabel={t("discover.openLiveMomentByWatching", {
                  title: live.title,
                  name: live.host.name,
                  viewers: live.viewers,
                })}
                accessibilityHint={t("discover.openThisLiveMoment")}
                style={[
                  s.card,
                  { overflow: "hidden", marginBottom: 15, minHeight: 44 },
                ]}
              >
                <Image
                  source={{ uri: live.thumbnail }}
                  style={{ width: "100%", aspectRatio: 16 / 9 }}
                  contentFit="cover"
                  accessible={false}
                />
                <View style={{ padding: SPACE[16], gap: SPACE[6] }}>
                  <Heading level={2} variant="cardTitle">
                    {live.title}
                  </Heading>
                  <T variant="meta" style={{ color: C.secondary }}>
                    {t("discover.watching", {
                      name: live.host.name,
                      viewers: live.viewers,
                    })}
                  </T>
                </View>
              </Pressable>
            ))
          ) : (
            <Empty
              headingLevel={2}
              icon="radio-outline"
              title={t("discover.aQuietMomentForNow")}
              text={t("discover.noOneIsLiveRightNow")}
              action={t("common.goLive")}
              onAction={() =>
                requireAuth(() => router.push("/create?mode=live"))
              }
            />
          )}
          {livesDisplayState === "content" && (
            <CollectionFooter
              itemLabel={t("discover.liveMoments")}
              canAppend={livesPage.canAppend}
              endState={livesPage.endState}
              onAppend={() => setLivesVisibleCount(livesPage.nextVisibleCount)}
            />
          )}
        </View>
      )}
    </AppShell>
  );
}
