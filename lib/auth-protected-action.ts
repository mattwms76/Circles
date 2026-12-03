import type { AuthGateState } from "./feed-ui-helpers";
import { t } from "./i18n";

type ProtectedActionResolution =
  | { kind: "run" }
  | { kind: "checking"; message: string }
  | { kind: "authError"; message: string }
  | { kind: "guest" };

/**
 * A callback captured while identity is unknown can contain an old account or
 * resource scope. Do not queue it for automatic replay: callers retain the
 * semantic target in their current keyed instance and the person explicitly
 * re-taps after the identity check settles.
 */
export function resolveProtectedActionRequest(
  authState: AuthGateState,
): ProtectedActionResolution {
  switch (authState) {
    case "authenticated":
      return { kind: "run" };
    case "checking":
      return {
        kind: "checking",
        message: t("auth.wereCheckingYourSignInPlease"),
      };
    case "error":
      return {
        kind: "authError",
        message: t("auth.weCouldntConfirmYourSignIn2"),
      };
    default:
      return { kind: "guest" };
  }
}
