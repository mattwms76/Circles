import { T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationCase } from "../../shared/moderation";

/** Observational only: this label never dispatches a decision or source mutation. */
export function reportReviewRequiredLabel(item: ModerationCase): string | null {
  // Older DTOs carry no approved capability; only explicit new flags are labelled.
  if (item.status !== "open" || item.reviewRequired === undefined) return null;
  if (item.reviewRequired === true)
    return "Human review required — report threshold reached. No automatic action.";
  if (item.reviewRequired === false)
    return "Below the current report threshold. Human review remains available.";
  return "Report threshold unavailable. Human review remains available.";
}
export function ReportReviewRequired({ item }: { item: ModerationCase }) {
  const label = reportReviewRequiredLabel(item);
  return label ? (
    <T
      style={styles.caseDetail}
      accessibilityLabel={label}
      testID="report-review-required"
    >
      {label}
    </T>
  ) : null;
}
