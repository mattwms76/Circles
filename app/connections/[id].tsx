import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { AppShell } from "@/components/app-shell";
import {
  Button,
  C,
  Empty,
  Heading,
  Loading,
  T,
  s,
} from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { UserAvatar } from "@/components/user-avatar";
import { useCircles } from "@/hooks/circles-context";

import { useConnectionsData } from "../../hooks/server/use-connections-data";
import { parsePositiveSafeId } from "../../lib/feed-ui-helpers";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";
import { SPACE } from "../../lib/ui-scales";

export default function ConnectionsScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { id, kind } = useLocalSearchParams<{
    id?: string | string[];
    kind?: string | string[];
  }>();
  const userId = parsePositiveSafeId(id);
  const listKind =
    (Array.isArray(kind) ? kind[0] : kind) === "following"
      ? "following"
      : "followers";
  const { user, showLogin, notify } = useCircles();
  const router = useRouter();
  const { connections, removeFollower } = useConnectionsData({
    userId: userId ?? 0,
    kind: listKind,
    enabled: !!userId && !!user,
  });
  const canRemove = listKind === "followers" && !!user && user.id === userId;

  async function remove(personId: number) {
    const ok = await confirmAction(
      t("profile.removeFollowerTitle"),
      t("profile.removeFollowerNote"),
      t("profile.removeFollower"),
    );
    if (!ok) return;
    try {
      await removeFollower.mutateAsync({ userId: personId });
    } catch {
      notify(t("profile.couldntRemoveFollower"), "error");
    }
  }
  const people = connections.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <AppShell>
      <View style={{ paddingVertical: SPACE[16], gap: SPACE[12] }}>
        <Heading level={1} variant="title">
          {listKind === "followers"
            ? t("profile.followersTitle")
            : t("profile.followingTitle")}
        </Heading>
        {!userId ? (
          <Empty
            icon="link-outline"
            title={t("profile.thisPersonCouldntBeFound")}
            text={t("profile.tryExploringOtherCreators")}
            action={t("feed.backToHome")}
            onAction={() => router.replace("/")}
          />
        ) : !user ? (
          <Empty
            title={t("profile.signInToSeePeople")}
            text={t("profile.signInToSeePeopleNote")}
            action={t("common.signIn")}
            onAction={showLogin}
          />
        ) : connections.isLoading ? (
          <Loading />
        ) : connections.isError && people.length === 0 ? (
          <Empty
            icon="people-outline"
            title={t("profile.weCouldntLoadThisList")}
            text={t("common.checkYourConnectionAndTryAgain")}
            action={t("common.tryAgain")}
            onAction={() => void connections.refetch()}
          />
        ) : people.length === 0 ? (
          <Empty
            icon="people-outline"
            title={
              listKind === "followers"
                ? t("profile.noFollowersYet")
                : t("profile.notFollowingAnyoneYet")
            }
            text={t("profile.peopleShowUpHere")}
          />
        ) : (
          <>
            {people.map((person) => (
              <View
                key={person.id}
                style={[s.row, { gap: SPACE[8], alignItems: "center" }]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("discover.viewSProfile", {
                    name: person.name,
                  })}
                  onPress={() => router.push(`/person/${person.id}`)}
                  style={[
                    s.row,
                    {
                      flex: 1,
                      minWidth: 0,
                      minHeight: 56,
                      gap: SPACE[12],
                      alignItems: "center",
                    },
                  ]}
                >
                  <UserAvatar
                    uri={person.avatar}
                    name={person.name}
                    size={44}
                    userId={person.id}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T numberOfLines={1} style={{ fontWeight: "700" }}>
                      {person.name}
                    </T>
                    <T
                      variant="meta"
                      numberOfLines={1}
                      style={{ color: C.muted }}
                    >
                      @{person.handle}
                    </T>
                  </View>
                </Pressable>
                {canRemove ? (
                  <Button
                    title={t("profile.removeFollower")}
                    accessibilityLabel={t("profile.removeFollowerLabel", {
                      name: person.name,
                    })}
                    secondary
                    loading={
                      removeFollower.isPending &&
                      removeFollower.variables?.userId === person.id
                    }
                    disabled={removeFollower.isPending}
                    onPress={() => void remove(person.id)}
                  />
                ) : null}
              </View>
            ))}
            {connections.hasNextPage ? (
              <Button
                title={t("profile.showMorePeople")}
                secondary
                loading={connections.isFetchingNextPage}
                onPress={() => void connections.fetchNextPage()}
              />
            ) : null}
          </>
        )}
      </View>
    </AppShell>
  );
}
