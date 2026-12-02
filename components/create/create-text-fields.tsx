import { SPACE } from "../../lib/ui-scales";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { View } from "react-native";
import { C, Input, T } from "@/components/circles-ui";
import {
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
} from "../../shared/stories";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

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
          label={
            mode === "circle"
              ? t("create.circleName")
              : t("create.liveSessionTitle")
          }
          placeholder={
            mode === "circle"
              ? t("create.eGSundayCoffeeClub")
              : t("create.whatAreWeTalkingAbout")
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
            ? t("create.aboutYourCircle")
            : mode === "live"
              ? t("create.description")
              : mode === "story"
                ? t("create.yourStory")
                : t("create.yourMoment")
        }
        placeholder={
          mode === "circle"
            ? t("create.whatBringsYourPeopleTogether")
            : t("create.aThoughtAStorySomethingWorth")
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
            {t("create.characters", {
              value: storyTextCodePoints(text.trim()),
              STORY_TEXT_MAX_CODE_POINTS,
            })}
          </T>
          <T variant="meta" style={{ color: C.secondary }}>
            {t("create.disappearsAfter24Hours")}
          </T>
          <T variant="caption" style={{ color: C.muted }}>
            {t("create.yourStoryStopsBeingVisibleAfter")}
          </T>
        </View>
      )}
    </>
  );
}
