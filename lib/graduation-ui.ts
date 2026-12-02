/** True when the home banner should invite the person to act. */
export function graduationNeedsAttention(
  data:
    | { phase: "none" }
    | { phase: "upcoming"; choicesOpen: boolean }
    | { phase: "moving"; pending: number }
    | undefined,
): boolean {
  if (!data) return false;
  if (data.phase === "moving") return data.pending > 0;
  if (data.phase === "upcoming") return data.choicesOpen;
  return false;
}
