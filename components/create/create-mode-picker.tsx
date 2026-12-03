import { ScrollView } from "react-native";
import { ComposerPill } from "../composer-pill";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

export function CreateModePicker({
  isDraftLocked,
  mode,
  selectMode,
}: Pick<CreateComposer, "isDraftLocked" | "mode" | "selectMode">) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t("create.creationModes")}
      accessibilityHint={t("create.swipeSidewaysToChooseMomentStory")}
      contentContainerStyle={{ gap: 8, paddingRight: 4 }}
    >
      <ComposerPill
        title={t("create.moment")}
        icon="image-outline"
        selected={mode === "post"}
        onPress={() => selectMode("post")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title={t("create.story")}
        icon="time-outline"
        selected={mode === "story"}
        onPress={() => selectMode("story")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title={t("common.circle")}
        icon="ellipse-outline"
        selected={mode === "circle"}
        onPress={() => selectMode("circle")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title={t("common.goLive")}
        icon="radio-outline"
        selected={mode === "live"}
        onPress={() => selectMode("live")}
        disabled={isDraftLocked}
      />
    </ScrollView>
  );
}
