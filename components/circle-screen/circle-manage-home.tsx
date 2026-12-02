import { View } from "react-native";
import { CircleHomeEditor } from "@/components/circle-home-panel";
import { Button, C, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";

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
      <T style={{ fontSize: 17, fontWeight: "700" }}>
        {t("circle.circleHome")}
      </T>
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
            {t("circle.setTheWelcomeCircleGuidelinesAnd")}
          </T>
          <Button
            title={t("circle.editCircleHome")}
            secondary
            onPress={() => setHomeEditorScope(homeScopeKey)}
            style={{ alignSelf: "flex-start" }}
          />
        </View>
      ) : (
        <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
          {homeUi.isLoading
            ? t("circle.checkingHomeEditingPermission")
            : homeUi.isError
              ? t("circle.homeEditingIsUnavailableUntilPermissions")
              : t("circle.homeEditingIsUnavailableUntilPermissions")}
        </T>
      )}
    </View>
  );
}
