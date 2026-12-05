import { type ViewStyle } from "react-native";

/** Measure each action container, including the more deeply padded confirmation. */
export function moderationDecisionLayout(availableWidth: number): {
  direction: "column" | "row";
  button: ViewStyle;
} {
  return availableWidth < 430
    ? { direction: "column", button: { width: "100%" } }
    : { direction: "row", button: { flex: 1 } };
}

export type ModerationWorkspaceProps = {
  circleId: number;
  viewerId: number;
  onBack: () => void;
  initialCaseId?: number | null;
};
