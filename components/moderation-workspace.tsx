import { formatModerationReportCount } from "./moderation-format";
import { useModerationWorkspace } from "../hooks/moderation-workspace/use-moderation-workspace";
import { ModerationWorkspaceView } from "./moderation-workspace/moderation-workspace-view";
import type { ModerationWorkspaceProps } from "../hooks/moderation-workspace/shared";

export { formatModerationReportCount };
export { moderationDecisionLayout } from "../hooks/moderation-workspace/shared";

export function ModerationWorkspace(props: ModerationWorkspaceProps) {
  const composer = useModerationWorkspace(props);
  return <ModerationWorkspaceView {...composer} />;
}
