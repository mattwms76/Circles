import { useModerationBase } from "./use-moderation-base";
import { useModerationData } from "./use-moderation-data";
import { useModerationAuthority } from "./use-moderation-authority";
import { useModerationNavigation } from "./use-moderation-navigation";
import { useModerationResolution } from "./use-moderation-resolution";
import type { ModerationWorkspaceProps } from "./shared";

export function useModerationWorkspace(props: ModerationWorkspaceProps) {
  const g0 = useModerationBase(props);
  const g1 = useModerationData(g0);
  const g2 = useModerationAuthority({ ...g0, ...g1 });
  const g3 = useModerationNavigation({ ...g0, ...g1, ...g2 });
  const g4 = useModerationResolution({ ...g0, ...g1, ...g2 });
  return { ...g0, ...g1, ...g2, ...g3, ...g4 };
}

export type ModerationWorkspaceModel = ReturnType<
  typeof useModerationWorkspace
>;
