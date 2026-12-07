import { View } from "react-native";

import { C, Icon, T } from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";

import { usePendingOfflineDrafts } from "../hooks/use-pending-offline-drafts";
import { t } from "../lib/i18n";
import { SPACE } from "../lib/ui-scales";

/** "2 waiting to send": posts and comments saved while offline, until they go out. */
export function PendingDraftsChip() {
  const { user } = useCircles();
  const count = usePendingOfflineDrafts(user?.id);
  if (!count) return null;
  return (
    <View
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: SPACE[6],
        minHeight: 32,
        paddingHorizontal: SPACE[12],
        borderRadius: 16,
        borderWidth: 1,
        borderColor: C.border,
        backgroundColor: C.paper,
        marginBottom: SPACE[12],
      }}
    >
      <Icon name="time-outline" color={C.muted} size={14} />
      <T variant="meta" style={{ color: C.muted }}>
        {t("feed.waitingToSend", { count })}
      </T>
    </View>
  );
}
