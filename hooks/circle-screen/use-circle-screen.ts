import { useCircleBase } from "./use-circle-base";
import { useCircleData } from "./use-circle-data";
import { useCircleMembership } from "./use-circle-membership";
import { useCircleManage } from "./use-circle-manage";

export function useCircleScreen() {
  const g0 = useCircleBase();
  const g1 = useCircleData(g0);
  const g2 = useCircleMembership({ ...g0, ...g1 });
  const g3 = useCircleManage({ ...g0, ...g1, ...g2 });
  return { ...g0, ...g1, ...g2, ...g3 };
}

export type CircleScreenModel = ReturnType<typeof useCircleScreen>;
