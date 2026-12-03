import { View } from "react-native";
import { Button, C, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { type LoadedCollectionEndState } from "@/lib/feed-ui-helpers";
import { t } from "../../lib/i18n";

export function CollectionFooter({
  itemLabel,
  canAppend,
  endState,
  onAppend,
  isLoading = false,
}: {
  itemLabel: string;
  canAppend: boolean;
  endState: LoadedCollectionEndState;
  onAppend: () => void;
  isLoading?: boolean;
}) {
  if (canAppend) {
    return (
      <Button
        title={t("discover.showMore", { itemLabel })}
        secondary
        loading={isLoading}
        disabled={isLoading}
        onPress={onAppend}
        style={{ alignSelf: "center", marginTop: 4 }}
      />
    );
  }

  return (
    <T
      style={{
        color: C.secondary,
        fontSize: 12,
        lineHeight: 18,
        textAlign: "center",
      }}
    >
      {endState === "continuation-unavailable"
        ? t("discover.thisLoadedPageIsFullRefine", { itemLabel })
        : t("discover.youveReachedTheEndOfThese", { itemLabel })}
    </T>
  );
}

export function RetainedPagedError({
  itemLabel,
  retryMode,
  onRetry,
}: {
  itemLabel: string;
  retryMode: "next" | "refresh";
  onRetry: () => void;
}) {
  const isNextPageRetry = retryMode === "next";
  return (
    <View style={{ alignItems: "center", gap: 8, marginTop: 12 }}>
      <StatusMessage
        message={
          isNextPageRetry
            ? t("discover.weCouldntLoadMoreYourLoaded", { itemLabel })
            : t("discover.weCouldntRefreshYourLoadedAre", { itemLabel })
        }
        tone="error"
        style={{ fontSize: 12, lineHeight: 18, textAlign: "center" }}
      />
      <Button
        title={
          isNextPageRetry
            ? t("discover.retryLoadingMore", { itemLabel })
            : t("discover.refresh", { itemLabel })
        }
        secondary
        onPress={onRetry}
        style={{ alignSelf: "center" }}
      />
    </View>
  );
}
