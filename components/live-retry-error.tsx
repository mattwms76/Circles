import { View } from "react-native";

import { Button, C, Icon, T } from "./circles-ui";
import { t } from "../lib/i18n";

/**
 * Shared recovery panel for a failed live data load. Both the lobby and the
 * single-stream route render it, so one failure reads the same way to a viewer.
 */
export function LiveRetryError({
  title,
  text,
  retrying,
  onRetry,
}: {
  title: string;
  text: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: "center", paddingVertical: 32, gap: 12 }}
    >
      <View
        style={{
          width: 66,
          height: 66,
          borderRadius: 33,
          backgroundColor: C.soft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="radio-outline" size={28} color={C.action} />
      </View>
      <T style={{ fontSize: 19, fontWeight: "700", textAlign: "center" }}>
        {title}
      </T>
      <T style={{ color: C.secondary, textAlign: "center", maxWidth: 330 }}>
        {text}
      </T>
      <Button
        title={t("common.tryAgain")}
        secondary
        loading={retrying}
        onPress={onRetry}
      />
    </View>
  );
}
