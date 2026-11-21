import { CircleHomePanel } from "@/components/circle-home-panel";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleHomeTab({
  canManageHome,
  canReadHome,
  currentHome,
  home,
  homeScopeKey,
  homeUi,
  setTab,
  tab,
}: Pick<
  CircleScreenModel,
  | "canManageHome"
  | "canReadHome"
  | "currentHome"
  | "home"
  | "homeScopeKey"
  | "homeUi"
  | "setTab"
  | "tab"
>) {
  return (
    <>
      {tab === "Home" && (
        <CircleHomePanel
          key={homeScopeKey}
          canRead={canReadHome}
          home={currentHome}
          isLoading={homeUi.isLoading}
          isError={homeUi.isError}
          onRetry={() => void home.refetch()}
          showSetupHints={canManageHome}
          onOpenFeed={() => setTab("Feed")}
        />
      )}
    </>
  );
}
