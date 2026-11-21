import { View } from "react-native";
import { CircleHomeEditor } from "@/components/circle-home-panel";
import { Button, C, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleManageHome({
  canManageHome,
  circleId,
  currentHome,
  feed,
  feedItems,
  homeEditorIsOpen,
  homeScopeKey,
  homeUi,
  setHomeEditorScope,
}: Pick<
  CircleScreenModel,
  | "canManageHome"
  | "circleId"
  | "currentHome"
  | "feed"
  | "feedItems"
  | "homeEditorIsOpen"
  | "homeScopeKey"
  | "homeUi"
  | "setHomeEditorScope"
>) {
  return (
    <View style={{ gap: 12 }}>
      <T style={{ fontSize: 17, fontWeight: "700" }}>Circle Home</T>
      {homeEditorIsOpen ? (
        <CircleHomeEditor
          key={homeScopeKey}
          scopeKey={homeScopeKey}
          circleId={circleId}
          home={currentHome}
          canEdit={canManageHome}
          isAuthorityAvailable={homeUi.isAuthorityAvailable}
          feedItems={feedItems}
          hasNextFeedPage={!!feed.hasNextPage}
          isFetchingNextFeedPage={feed.isFetchingNextPage}
          onLoadMoreFeedItems={() => void feed.fetchNextPage()}
          onClose={() => setHomeEditorScope(null)}
        />
      ) : canManageHome ? (
        <View style={[s.card, { padding: 16, gap: 10 }]}>
          <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
            Set the welcome, circle guidelines, and one pinned existing moment.
          </T>
          <Button
            title="Edit Circle Home"
            secondary
            onPress={() => setHomeEditorScope(homeScopeKey)}
            style={{ alignSelf: "flex-start" }}
          />
        </View>
      ) : (
        <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
          {homeUi.isLoading
            ? "Checking Home editing permission…"
            : homeUi.isError
              ? "Home editing is unavailable until permissions can be confirmed."
              : "Home editing is unavailable until permissions can be confirmed."}
        </T>
      )}
    </View>
  );
}
