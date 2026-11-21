import { useCirclesState } from "./use-circles-state";
import { useCirclesEnvironment } from "./use-circles-environment";
import { useCirclesLogoutRecovery } from "./use-circles-logout-recovery";
import { useCirclesSession } from "./use-circles-session";
import { useCirclesNotices } from "./use-circles-notices";
import { useCirclesLive } from "./use-circles-live";
import { useCirclesActorBoundary } from "./use-circles-actor-boundary";
import { useCirclesLogout } from "./use-circles-logout";
import { useCirclesAccountActions } from "./use-circles-account-actions";
import { useCirclesAuthGate } from "./use-circles-auth-gate";
import type { CirclesProviderProps } from "./shared";

export function useCirclesProvider(props: CirclesProviderProps) {
  const g0 = useCirclesState(props);
  const g1 = useCirclesEnvironment(g0);
  const g2 = useCirclesLogoutRecovery({ ...g0, ...g1 });
  const g3 = useCirclesSession({ ...g0, ...g1, ...g2 });
  const g4 = useCirclesNotices(g0);
  const g5 = useCirclesLive({ ...g0, ...g3 });
  const g6 = useCirclesActorBoundary({ ...g0, ...g3, ...g4 });
  const g7 = useCirclesLogout({ ...g0, ...g3, ...g4, ...g5 });
  const g8 = useCirclesAccountActions({ ...g0, ...g3, ...g4, ...g7 });
  const g9 = useCirclesAuthGate({ ...g0, ...g2, ...g3, ...g4 });
  return {
    ...g0,
    ...g1,
    ...g2,
    ...g3,
    ...g4,
    ...g5,
    ...g6,
    ...g7,
    ...g8,
    ...g9,
  };
}

export type CirclesProviderModel = ReturnType<typeof useCirclesProvider>;
