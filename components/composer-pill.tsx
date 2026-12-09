import { SPACE, TYPE } from "../lib/ui-scales";

import { controlAccessibilityProps } from "../lib/control-accessibility";

import { Pressable } from "react-native";

import * as ImagePicker from "expo-image-picker";

import { type Batch1OperationScope } from "@/lib/batch1-mutation-feedback";
import { type CreateMode, type ReusableUpload } from "@/lib/feed-ui-helpers";
import {
  d28014PrivacyPillControlStyle,
  d28014PrivacyPillLabelStyle,
} from "../lib/privacy-pill";

import { C, Icon, T, type IconName } from "@/components/circles-ui";

import type { RecordedVideoDraft } from "@/shared/recorded-video";

export type ComposerPublishSnapshot = {
  mode: CreateMode;
  text: string;
  name: string;
  category: string;
  privacy: "public" | "private";
  circleId: number | undefined;
  asset: ImagePicker.ImagePickerAsset | null;
  /** Extra photos after the primary asset (multi-photo posts). */
  extraAssets?: ImagePicker.ImagePickerAsset[];
  recordedDraft: RecordedVideoDraft | null;
  reusableUpload: ReusableUpload | null;
  liveThumbnail: string;
};

export type ComposerPublishError = {
  scope: Batch1OperationScope;
  message: string;
};

export function composerResourceId(
  mode: CreateMode,
  circleId: number | undefined,
) {
  return `composer:${mode}:${circleId ?? "everyone"}`;
}

export function ComposerPill({
  title,
  selected = false,
  onPress,
  icon,
  disabled = false,
  privacyPill = false,
}: {
  title: string;
  selected?: boolean;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  privacyPill?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      {...controlAccessibilityProps({ selected, disabled })}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          paddingHorizontal: SPACE[16],
          paddingVertical: SPACE[10],
          minHeight: 44,
          borderRadius: 24,
          backgroundColor: selected ? C.ink : C.paper,
          borderWidth: 1,
          borderColor: selected ? C.ink : C.controlBorder,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: SPACE[6],
          opacity: disabled ? 0.55 : pressed ? 0.7 : 1,
        },
        privacyPill && d28014PrivacyPillControlStyle,
      ]}
    >
      {icon && (
        <Icon name={icon} size={15} color={selected ? C.onInk : C.secondary} />
      )}
      <T
        style={[
          {
            ...TYPE.meta,
            fontWeight: "600",
            color: selected ? C.onInk : C.secondary,
          },
          privacyPill && d28014PrivacyPillLabelStyle,
        ]}
      >
        {title}
      </T>
    </Pressable>
  );
}
