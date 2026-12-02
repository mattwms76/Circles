import { View } from "react-native";

import { type D28012CirclePageDisplayState } from "@/lib/circle-pages";

import { StatusMessage } from "@/components/status-message";

import { Button } from "@/components/circles-ui";
import { t } from "../lib/i18n";

export function CircleRetainedPageRecovery({
  displayState,
  itemName,
  onRetryNextPage,
  onRefresh,
  pending = false,
}: {
  displayState: D28012CirclePageDisplayState;
  itemName: string;
  onRetryNextPage: () => void;
  onRefresh: () => void;
  /** The offered retry's request is in flight; repeated taps are ignored. */
  pending?: boolean;
}) {
  if (!displayState.showRetainedError || !displayState.retryMode) return null;

  const isContinuationError = displayState.retryMode === "next";
  return (
    <View style={{ gap: 8, marginTop: 8 }}>
      <StatusMessage
        message={
          isContinuationError
            ? t("circle.weCouldntLoadMoreTheAlready", { itemName })
            : t("circle.weCouldntRefreshTheAlreadyHere", { itemName })
        }
        tone="error"
      />
      <Button
        title={
          isContinuationError
            ? t("circle.retryLoadingMore", { itemName })
            : t("circle.refresh", { itemName })
        }
        secondary
        loading={pending}
        onPress={isContinuationError ? onRetryNextPage : onRefresh}
        style={{ alignSelf: "flex-start" }}
      />
    </View>
  );
}
