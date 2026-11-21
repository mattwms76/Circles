import { ScrollView } from "react-native";
import { ComposerPill } from "../composer-pill";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateModePicker({
  isDraftLocked,
  mode,
  selectMode,
}: Pick<CreateComposer, "isDraftLocked" | "mode" | "selectMode">) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Creation modes"
      accessibilityHint="Swipe sideways to choose Moment, Story, Circle, or Go live"
      contentContainerStyle={{ gap: 8, paddingRight: 4 }}
    >
      <ComposerPill
        title="Moment"
        icon="image-outline"
        selected={mode === "post"}
        onPress={() => selectMode("post")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title="Story"
        icon="time-outline"
        selected={mode === "story"}
        onPress={() => selectMode("story")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title="Circle"
        icon="ellipse-outline"
        selected={mode === "circle"}
        onPress={() => selectMode("circle")}
        disabled={isDraftLocked}
      />
      <ComposerPill
        title="Go live"
        icon="radio-outline"
        selected={mode === "live"}
        onPress={() => selectMode("live")}
        disabled={isDraftLocked}
      />
    </ScrollView>
  );
}
