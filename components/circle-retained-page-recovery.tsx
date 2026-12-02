import { View } from "react-native";

import { type D28012CirclePageDisplayState } from "@/lib/circle-pages";

import { StatusMessage } from "@/components/status-message";

import { Button } from "@/components/circles-ui";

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
            ? `We couldn’t load more ${itemName}. The ${itemName} already here are still available.`
            : `We couldn’t refresh ${itemName}. The ${itemName} already here are still available.`
        }
        tone="error"
      />
      <Button
        title={
          isContinuationError
            ? `Retry loading more ${itemName}`
            : `Refresh ${itemName}`
        }
        secondary
        loading={pending}
        onPress={isContinuationError ? onRetryNextPage : onRefresh}
        style={{ alignSelf: "flex-start" }}
      />
    </View>
  );
}
