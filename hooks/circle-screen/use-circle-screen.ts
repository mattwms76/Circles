import { useEffect, useRef } from "react";
import { useLocalSearchParams } from "expo-router";
import { useCircleBase } from "./use-circle-base";
import { useCircleData } from "./use-circle-data";
import { useCircleMembership } from "./use-circle-membership";
import { useCircleManage } from "./use-circle-manage";

export function useCircleScreen() {
  const { section } = useLocalSearchParams<{
    section?: string | string[];
  }>();
  const g0 = useCircleBase();
  const g1 = useCircleData(g0);
  const g2 = useCircleMembership({ ...g0, ...g1 });
  const g3 = useCircleManage({ ...g0, ...g1, ...g2 });
  const model = { ...g0, ...g1, ...g2, ...g3 };
  const { circleId, manageTabAvailable, setTab } = model;
  const openedManage = useRef(false);
  useEffect(() => {
    openedManage.current = false;
  }, [circleId]);
  useEffect(() => {
    const requested = Array.isArray(section) ? section[0] : section;
    if (requested !== "Manage" || !manageTabAvailable || openedManage.current)
      return;
    openedManage.current = true;
    setTab("Manage");
  }, [section, circleId, manageTabAvailable, setTab]);
  return model;
}

export type CircleScreenModel = ReturnType<typeof useCircleScreen>;
