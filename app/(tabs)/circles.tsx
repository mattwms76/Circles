import { CIRCLE_CATEGORIES } from "../../shared/circle-categories";
import { SPACE, TYPE } from "../../lib/ui-scales";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { d4Copy } from "../../lib/design-d4-copy";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "@/components/media-image";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { resolvePagedDisplayState } from "../../lib/paged-display";
import { A26_CIRCLE_HERO_BACKPLATE_COLOR } from "../../lib/directory-ui";
import { countLabel } from "../../lib/count-copy";
import { AppShell } from "@/components/app-shell";
import { CircleCard } from "@/components/circle-card";
import { OnboardingEntry } from "@/components/onboarding-entry";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  photo,
  Pill,
  s,
  T,
} from "@/components/circles-ui";
import { displayUri } from "../../lib/display-uri";
import { useCirclesScreenData } from "../../hooks/server/use-circles-screen-data";
import { t } from "../../lib/i18n";
import { circleCategoryLabel } from "../../lib/circle-category-label";
import { useLocale } from "../../lib/i18n/use-locale";

export default function CirclesScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compactHero = width < 600;
  const { requireAuth } = useCircles();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [joinedOnly, setJoinedOnly] = useState(false);
  const hasCircleFilters = !!search.trim() || category !== "All";
  const { circles } = useCirclesScreenData({ search, category, joinedOnly });
  const items = circles.data?.pages.flatMap((page) => page.items) ?? [];
  const circlesDisplayState = resolvePagedDisplayState({
    isLoading: circles.isLoading,
    isError: circles.isError,
    hasContent: items.length > 0 || !!circles.hasNextPage,
    isFetchingNextPage: circles.isFetchingNextPage,
    isFetchNextPageError: circles.isFetchNextPageError,
    isRefetchError: circles.isRefetchError,
    error: circles.error,
  });
  const retainedRetryLoading =
    circlesDisplayState.retryMode === "next"
      ? circles.isFetchingNextPage
      : circles.isRefetching;
  return (
    <AppShell>
      <View style={{ gap: compactHero ? 14 : 21 }}>
        <View style={[s.between, { alignItems: "flex-start", gap: 12 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T style={s.eyebrow}>{t("circle.aPlaceToBelong")}</T>
            <Heading style={[s.title, { marginTop: 6 }]}>
              {t("circle.findYourPeople")}
            </Heading>
          </View>
          <IconButton
            icon="add"
            color={C.action}
            label={t("circle.createACircle")}
            onPress={() =>
              requireAuth(() => router.push("/create?mode=circle"))
            }
            style={{
              borderRadius: 13,
              backgroundColor: C.soft,
            }}
          />
        </View>
        <View
          style={{
            overflow: "hidden",
            borderRadius: 19,
            minHeight: compactHero ? 96 : 174,
            backgroundColor: "#506744",
          }}
        >
          <Image
            accessible={false}
            source={{ uri: displayUri(photo.mountains) }}
            style={{
              position: "absolute",
              width: "100%",
              height: "100%",
              opacity: 0.55,
            }}
            contentFit="cover"
          />
          <View style={{ padding: compactHero ? SPACE[8] : SPACE[24] }}>
            <View
              style={{
                alignSelf: "flex-start",
                maxWidth: "100%",
                gap: compactHero ? 0 : SPACE[8],
                paddingHorizontal: compactHero ? SPACE[10] : SPACE[14],
                paddingVertical: compactHero ? SPACE[6] : SPACE[12],
                borderRadius: 12,
                backgroundColor: A26_CIRCLE_HERO_BACKPLATE_COLOR,
              }}
            >
              {!compactHero && (
                <T
                  variant="eyebrow"
                  style={{
                    color: "#EEF6E9",
                  }}
                >
                  {t("circle.lifeIsBetterTogether")}
                </T>
              )}
              <T
                variant={compactHero ? "sectionTitle" : "title"}
                style={{
                  color: C.onInk,
                  letterSpacing: -0.7,
                }}
              >
                {compactHero
                  ? t("circle.yourKindOfPeople")
                  : t("circle.bigPassionsYourKindOfPeople")}
              </T>
              <Pressable
                onPress={() => {
                  setCategory("Outdoors");
                  setJoinedOnly(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={t("circle.exploreOutdoorCircles")}
                style={{
                  alignSelf: "flex-start",
                  minHeight: 44,
                  justifyContent: "center",
                }}
              >
                <T variant="meta" style={{ color: C.onInk, fontWeight: "600" }}>
                  {t("circle.exploreTheOutdoors")}
                </T>
              </Pressable>
            </View>
          </View>
        </View>
        <OnboardingEntry />
        <View
          style={[
            s.row,
            {
              backgroundColor: C.paper,
              borderWidth: 1,
              borderColor: C.controlBorder,
              borderRadius: 13,
              paddingHorizontal: 14,
              gap: 9,
            },
          ]}
        >
          <Icon name="search-outline" color={C.muted} size={18} />
          <TextInput
            placeholder={t("circle.findACircleForYourThing")}
            value={search}
            onChangeText={setSearch}
            maxLength={120}
            accessibilityLabel={t("circle.searchCircles")}
            placeholderTextColor={C.muted}
            style={{
              flex: 1,
              minWidth: 0,
              ...TYPE.body,
              color: C.ink,
              paddingVertical: SPACE[14],
            }}
          />
        </View>
        <ScrollView
          showsVerticalScrollIndicator={false}
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={t("circle.circleCategories")}
          accessibilityHint={t("circle.swipeSidewaysToBrowseAllCircle")}
          contentContainerStyle={{ gap: 7, paddingRight: 20 }}
        >
          {["All", ...CIRCLE_CATEGORIES].map((item) => (
            <Pill
              key={item}
              title={circleCategoryLabel(item)}
              selected={category === item}
              onPress={() => setCategory(item)}
            />
          ))}
        </ScrollView>
        <View
          style={[
            s.between,
            { alignItems: "center", gap: 8, flexWrap: "wrap" },
          ]}
        >
          <View style={[s.row, { gap: 18 }]}>
            <Pressable
              accessibilityRole="tab"
              {...controlAccessibilityProps({ selected: !joinedOnly }, "tab")}
              onPress={() => setJoinedOnly(false)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T
                style={{
                  fontSize: 15,
                  fontWeight: !joinedOnly ? "700" : "500",
                  color: !joinedOnly ? C.ink : C.muted,
                }}
              >
                {t("circle.discoverCircles")}
              </T>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              {...controlAccessibilityProps({ selected: joinedOnly }, "tab")}
              onPress={() => setJoinedOnly(true)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T
                style={{
                  fontSize: 15,
                  fontWeight: joinedOnly ? "700" : "500",
                  color: joinedOnly ? C.ink : C.muted,
                }}
              >
                {t("common.yourCircles")}
              </T>
            </Pressable>
          </View>
          <T
            style={{
              color: C.muted,
              fontSize: 12,
              lineHeight: 18,
              marginLeft: "auto",
            }}
          >
            {countLabel(items.length, "circle")}
          </T>
        </View>
      </View>
      <View style={{ marginTop: 20 }}>
        {circlesDisplayState.kind === "loading" ? (
          <Loading />
        ) : circlesDisplayState.kind === "error" ? (
          <Empty
            title={t("circle.weCouldntLoadYourCircles")}
            text={
              circles.error?.message ||
              t("common.checkYourConnectionAndTryAgain")
            }
            action={t("common.tryAgain")}
            actionLoading={circles.isFetching}
            actionDisabled={circles.isFetching}
            onAction={() => {
              void circles.refetch();
            }}
          />
        ) : circlesDisplayState.kind === "empty" ? (
          <Empty
            icon="ellipse-outline"
            title={
              hasCircleFilters
                ? d4Copy("noCircleMatches")
                : joinedOnly
                  ? t("circle.yourPeopleAreOutThere")
                  : t("circle.noCirclesFound")
            }
            text={
              hasCircleFilters
                ? d4Copy(joinedOnly ? "yourCircleMatches" : "circleMatches")
                : joinedOnly
                  ? t("circle.joinACommunityThatFeelsLike")
                  : t("circle.tryADifferentSearchOrStart")
            }
            action={
              hasCircleFilters
                ? d4Copy("clearCircleFilters")
                : joinedOnly
                  ? t("common.exploreCircles")
                  : t("circle.createACircle")
            }
            onAction={() => {
              if (hasCircleFilters) {
                setSearch("");
                setCategory("All");
                return;
              }
              if (joinedOnly) setJoinedOnly(false);
              else requireAuth(() => router.push("/create?mode=circle"));
            }}
          />
        ) : (
          items.map((circle) => <CircleCard key={circle.id} circle={circle} />)
        )}
        {circlesDisplayState.kind === "content" &&
          circlesDisplayState.showRetainedError && (
            <View style={{ alignItems: "center", gap: 8, marginTop: 12 }}>
              <T
                accessibilityRole="alert"
                style={{ fontSize: 12, lineHeight: 18, textAlign: "center" }}
              >
                {circlesDisplayState.retryMode === "next"
                  ? t("circle.weCouldntLoadMoreCirclesYour")
                  : t("circle.weCouldntRefreshCirclesYourLoaded")}
              </T>
              <Button
                title={
                  circlesDisplayState.retryMode === "next"
                    ? t("circle.retryLoadingMoreCircles")
                    : t("circle.refreshCircles")
                }
                secondary
                loading={retainedRetryLoading}
                disabled={retainedRetryLoading}
                onPress={() => {
                  if (circlesDisplayState.retryMode === "next") {
                    void circles.fetchNextPage();
                    return;
                  }
                  void circles.refetch();
                }}
                style={{ alignSelf: "center" }}
              />
            </View>
          )}
        {circlesDisplayState.kind === "content" &&
          (circles.hasNextPage ? (
            <Button
              title={t("circle.showMoreCircles")}
              secondary
              loading={circles.isFetchingNextPage}
              onPress={() => void circles.fetchNextPage()}
              style={{ alignSelf: "center", marginTop: 4 }}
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
              {t("circle.youveReachedTheEndOfThese")}
            </T>
          ))}
      </View>
    </AppShell>
  );
}
