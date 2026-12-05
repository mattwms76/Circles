import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, View } from "react-native";
import { T } from "../circles-ui";
import { styles } from "../moderation-workspace-styles";
import type { ModerationWorkspaceModel } from "../../hooks/moderation-workspace/use-moderation-workspace";
import { t } from "../../lib/i18n";

export function ModerationFilterBar({
  authorityLocked,
  filter,
  pendingDecision,
  selectFilter,
}: Pick<
  ModerationWorkspaceModel,
  "authorityLocked" | "filter" | "pendingDecision" | "selectFilter"
>) {
  return (
    <View accessibilityRole="tablist" style={styles.filters}>
      {(["open", "resolved", "pending_appeals"] as const).map((nextFilter) => {
        const selectedFilter = filter === nextFilter;
        const label =
          nextFilter === "open"
            ? t("moderation.open")
            : nextFilter === "pending_appeals"
              ? t("moderation.pendingAppeals")
              : t("moderation.resolved");
        return (
          <Pressable
            key={nextFilter}
            accessibilityRole="tab"
            accessibilityLabel={t("moderation.showReports", {
              label: label.toLowerCase(),
            })}
            {...controlAccessibilityProps(
              {
                selected: selectedFilter,
                disabled: authorityLocked || !!pendingDecision,
              },
              "tab",
            )}
            disabled={authorityLocked || !!pendingDecision}
            onPress={() => selectFilter(nextFilter)}
            style={({ pressed }) => [
              styles.filter,
              selectedFilter && styles.filterSelected,
              pressed && !authorityLocked && !pendingDecision && styles.pressed,
              (authorityLocked || !!pendingDecision) && styles.disabled,
            ]}
          >
            <T
              style={[
                styles.filterText,
                selectedFilter && styles.filterTextSelected,
              ]}
            >
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
