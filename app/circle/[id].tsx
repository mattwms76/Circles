import { useLocalSearchParams } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { batch3AccountResourceScope } from "@/lib/batch3-account-resource-scope";

import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";

import { useCircleScreen } from "../../hooks/circle-screen/use-circle-screen";
import { CircleScreenView } from "../../components/circle-screen/circle-screen-view";

export default function CircleScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const routeCircleId = parsePositiveSafeId(id);
  const { user } = useCircles();
  const circleScope = batch3AccountResourceScope(
    user?.id,
    `circle:${routeCircleId ?? 0}`,
  );

  return (
    <CircleScreenInstance
      key={circleScope ?? `guest:circle:${routeCircleId ?? 0}`}
    />
  );
}

function CircleScreenInstance() {
  const composer = useCircleScreen();
  return <CircleScreenView {...composer} />;
}
