import { SPACE } from "../../lib/ui-scales";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { View } from "react-native";
import { C, Input, T } from "@/components/circles-ui";
import {
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
} from "../../shared/stories";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateTextFields({
  changeName,
  isDraftLocked,
  mode,
  name,
  setText,
  text,
}: Pick<
  CreateComposer,
  "changeName" | "isDraftLocked" | "mode" | "name" | "setText" | "text"
>) {
  return (
    <>
      {(mode === "circle" || mode === "live") && (
        <Input
          value={name}
          onChangeText={changeName}
          label={mode === "circle" ? "CIRCLE NAME" : "LIVE SESSION TITLE"}
          placeholder={
            mode === "circle"
              ? "e.g. Sunday Coffee Club"
              : "What are we talking about?"
          }
          editable={!isDraftLocked}
          {...controlAccessibilityProps({ disabled: isDraftLocked })}
        />
      )}
      <Input
        value={text}
        onChangeText={setText}
        multiline
        label={
          mode === "circle"
            ? "ABOUT YOUR CIRCLE"
            : mode === "live"
              ? "DESCRIPTION"
              : mode === "story"
                ? "YOUR STORY"
                : "YOUR MOMENT"
        }
        placeholder={
          mode === "circle"
            ? "What brings your people together?"
            : "A thought, a story, something worth sharing…"
        }
        editable={!isDraftLocked}
        {...controlAccessibilityProps({ disabled: isDraftLocked })}
      />
      {mode === "story" && (
        <View testID="create-story-details" style={{ gap: SPACE[6] }}>
          <T
            variant="meta"
            style={{
              color:
                storyTextCodePoints(text.trim()) > STORY_TEXT_MAX_CODE_POINTS
                  ? C.coral
                  : C.secondary,
            }}
          >
            {storyTextCodePoints(text.trim())} / {STORY_TEXT_MAX_CODE_POINTS}{" "}
            characters
          </T>
          <T variant="meta" style={{ color: C.secondary }}>
            Disappears after 24 hours
          </T>
          <T variant="caption" style={{ color: C.muted }}>
            Your story stops being visible after 24 hours. This does not promise
            deletion of the uploaded file.
          </T>
        </View>
      )}
    </>
  );
}
