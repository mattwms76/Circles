import { controlAccessibilityProps } from "../lib/control-accessibility";
import React, { useState } from "react";
import {
  destinationAccessibilityProps,
  destinationPressHandler,
} from "../lib/app-navigation-state";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextProps,
  type TextInputInstance,
  type ViewStyle,
} from "react-native";
import { Image } from "@/components/media-image";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle as SvgCircle } from "react-native-svg";
import { buttonVisualTokens, controlFocusStyle } from "@/lib/ui-accessibility";
import { LiveAvatarRing } from "@/components/live-avatar-ring";
import { formatRelativeTime } from "../lib/relative-time";

import { C, useResolvedColorValue } from "../lib/circles-theme";
import { TYPE, SPACE, textMetrics, type TypeRole } from "../lib/ui-scales";
import { t } from "../lib/i18n";
export { C, TYPE, SPACE };
export {
  CIRCLES_PALETTES,
  resolveColor,
  useResolvedColor,
  resolveColorValue,
  useResolvedColorValue,
  useAppliedColorScheme,
} from "../lib/circles-theme";
export type {
  CirclesColorToken,
  CirclesPalette,
  CirclesScheme,
} from "../lib/circles-theme";
export type { TypeRole } from "../lib/ui-scales";
export type IconName = React.ComponentProps<typeof Ionicons>["name"];
export function Icon({
  name,
  size = 22,
  color = C.ink,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  // Icons are decorative: every control that shows one carries its own label, so the icon-font
  // glyph (a private-use character such as "\uf58d") must never leak into an accessible name.
  return (
    <Ionicons
      name={name}
      size={size}
      color={color}
      aria-hidden
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
export type TProps = TextProps & { variant?: TypeRole };
export function T({ style, variant, ...props }: TProps) {
  const role = variant ? TYPE[variant] : undefined;
  const resolved = StyleSheet.flatten([role, style]) || {};
  const { fontSize, lineHeight } = textMetrics(
    resolved.fontSize,
    resolved.lineHeight,
  );
  return (
    <Text
      {...props}
      style={[
        { color: C.ink, flexShrink: 1 },
        role,
        style,
        { fontSize, lineHeight },
      ]}
    />
  );
}

export function Heading({
  level = 1,
  ...props
}: TProps & { level?: 1 | 2 | 3 }) {
  return (
    <T {...props} accessibilityRole="header" {...{ "aria-level": level }} />
  );
}
export function Logo({
  size = 35,
  color = C.coral,
}: {
  size?: number;
  color?: string;
}) {
  const strokeColor = useResolvedColorValue(color);
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <SvgCircle
        cx="17"
        cy="17"
        r="11"
        fill="none"
        stroke={strokeColor}
        strokeWidth="4.2"
      />
      <SvgCircle
        cx="28"
        cy="28"
        r="11"
        fill="none"
        stroke={strokeColor}
        strokeWidth="4.2"
      />
    </Svg>
  );
}
export function Wordmark({ compact = false }: { compact?: boolean } = {}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: compact ? SPACE[6] : SPACE[8],
      }}
    >
      <Logo size={compact ? 28 : 35} />
      <T
        style={{
          fontSize: compact ? 24 : 32,
          lineHeight: compact ? 33 : 40,
          letterSpacing: -1.7,
          fontWeight: "800",
        }}
      >
        {t("shell.circles")}
        <T
          style={{
            color: C.coral,
            fontSize: compact ? 26 : 34,
            lineHeight: compact ? 36 : 46,
          }}
        >
          .
        </T>
      </T>
    </View>
  );
}
export type AvatarProps = {
  uri?: string | null;
  name?: string;
  size?: number;
  ring?: boolean;
  /** Decorative live state supplied by the identity-aware UserAvatar wrapper. */
  live?: boolean;
  /** Stops the decorative animation while the application is backgrounded. */
  livePulse?: boolean;
  /** Identity wrapper supplies authoritative accessible live state. */
  accessibilityLabel?: string;
  /**
   * Name the avatar for assistive tech with `name` when no name is shown next to it. Leave false
   * (the default) where the name is adjacent so screen readers don't announce it twice.
   */
  labelled?: boolean;
};

function avatarFallback(name: string, size: number) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: C.sage,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T
        style={{
          fontWeight: "700",
          color: C.secondary,
          fontSize: size * 0.34,
        }}
      >
        {name.slice(0, 1).toUpperCase() || "C"}
      </T>
    </View>
  );
}

export function Avatar({
  uri,
  name = "",
  size = 40,
  ring = false,
  live = false,
  livePulse = false,
  accessibilityLabel,
  labelled = false,
}: AvatarProps) {
  // A labelled avatar is one image named for the person. Otherwise the person's name is already
  // adjacent (a row, a byline, a profile heading), so the picture is decorative and hidden.
  const label = accessibilityLabel ?? (labelled && name ? name : undefined);
  return (
    <View
      accessible={!!label}
      accessibilityRole={label ? "image" : undefined}
      accessibilityLabel={label}
      aria-hidden={label ? undefined : true}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={!label}
      style={{
        width: size + (ring ? 8 : 0),
        height: size + (ring ? 8 : 0),
        borderRadius: size,
        borderWidth: ring ? 1.7 : 0,
        borderColor: C.coral,
        padding: ring ? 2.3 : 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          accessible={false}
          style={{ width: size, height: size, borderRadius: size }}
          contentFit="cover"
          transition={180}
          fallback={avatarFallback(name, size)}
        />
      ) : (
        avatarFallback(name, size)
      )}
      <LiveAvatarRing
        size={size + (ring ? 8 : 0)}
        live={live}
        animate={livePulse}
        inset={ring ? 4 : 0}
        avatarSize={size}
      />
    </View>
  );
}
export function Button({
  title,
  accessibilityLabel,
  onPress,
  icon,
  secondary = false,
  loading = false,
  disabled = false,
  style,
  href,
  expanded,
}: {
  title: string;
  accessibilityLabel?: string;
  onPress: () => void;
  icon?: IconName;
  secondary?: boolean;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  href?: string;
  expanded?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;
  const restingTokens = buttonVisualTokens(
    {
      secondary,
      disabled,
      loading,
      pressed: false,
    },
    C,
  );

  return (
    <Pressable
      accessibilityRole="button"
      {...(href && !isDisabled
        ? destinationAccessibilityProps(Platform.OS, href)
        : {})}
      accessibilityLabel={accessibilityLabel ?? title}
      {...controlAccessibilityProps({ disabled: isDisabled, busy: loading })}
      {...(expanded !== undefined
        ? {
            accessibilityState: {
              disabled: isDisabled,
              busy: loading,
              expanded,
            },
            "aria-expanded": expanded,
          }
        : {})}
      disabled={isDisabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={destinationPressHandler(href ? Platform.OS : "native", () => {
        if (!isDisabled) onPress();
      })}
      style={({ pressed }) => {
        const visual = buttonVisualTokens(
          {
            secondary,
            disabled,
            loading,
            pressed,
          },
          C,
        );
        return [
          {
            backgroundColor: visual.backgroundColor,
            borderRadius: 14,
            paddingHorizontal: 18,
            paddingVertical: 13,
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "row",
            gap: 8,
            borderWidth: visual.borderWidth,
            borderColor: visual.borderColor ?? C.border,
          },
          style,
          // Caller layout styles must not erase the functional state treatment.
          { minHeight: 48 },
          {
            backgroundColor: visual.backgroundColor,
            borderWidth: visual.borderWidth,
            borderColor: visual.borderColor,
            ...controlFocusStyle(focused && !isDisabled, Platform.OS),
          },
        ];
      }}
    >
      <>
        {loading && <ActivityIndicator color={restingTokens.foregroundColor} />}
        {!loading && icon && (
          <Icon name={icon} size={18} color={restingTokens.foregroundColor} />
        )}
        <T
          variant="bodyStrong"
          style={{
            color: restingTokens.foregroundColor,
            textAlign: "center",
            flexShrink: 1,
          }}
        >
          {title}
        </T>
      </>
    </Pressable>
  );
}
export function IconButton({
  icon,
  onPress,
  size = 22,
  color = C.ink,
  badge,
  style,
  label,
  disabled = false,
  loading = false,
  href,
  expanded,
}: {
  icon: IconName;
  onPress: () => void;
  size?: number;
  color?: string;
  badge?: boolean;
  style?: ViewStyle;
  /** Required: an icon glyph name is not a meaningful screen-reader name. */
  label: string;
  disabled?: boolean;
  loading?: boolean;
  href?: string;
  expanded?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      {...(href && !isDisabled
        ? destinationAccessibilityProps(Platform.OS, href)
        : {})}
      accessibilityLabel={label}
      {...controlAccessibilityProps({ disabled: isDisabled, busy: loading })}
      {...(expanded !== undefined
        ? {
            accessibilityState: {
              disabled: isDisabled,
              busy: loading,
              expanded,
            },
            "aria-expanded": expanded,
          }
        : {})}
      disabled={isDisabled}
      onPress={destinationPressHandler(href ? Platform.OS : "native", () => {
        if (!isDisabled) onPress();
      })}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hitSlop={8}
      style={({ pressed }) => [
        {
          padding: 8,
          borderRadius: 30,
          backgroundColor: loading
            ? C.soft
            : disabled
              ? C.bg
              : pressed
                ? C.sage
                : C.paper,
          borderWidth: loading ? 2 : 1,
          borderColor: loading
            ? C.action
            : disabled
              ? C.border
              : pressed
                ? C.controlBorder
                : C.paper,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
        {
          minWidth: 44,
          minHeight: 44,
          backgroundColor: loading
            ? C.soft
            : disabled
              ? C.bg
              : pressed
                ? C.sage
                : C.paper,
          borderWidth: loading ? 2 : 1,
          borderColor: loading
            ? C.action
            : disabled
              ? C.border
              : pressed
                ? C.controlBorder
                : C.paper,
          ...controlFocusStyle(focused && !isDisabled, Platform.OS),
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={C.action} />
      ) : (
        <Icon name={icon} size={size} color={disabled ? C.secondary : color} />
      )}
      {badge && (
        <View
          style={{
            position: "absolute",
            top: 6,
            right: 7,
            width: 6,
            height: 6,
            backgroundColor: C.coral,
            borderRadius: 4,
            borderWidth: 1,
            borderColor: C.bg,
          }}
        />
      )}
    </Pressable>
  );
}
export function Pill({
  title,
  selected,
  onPress,
  icon,
}: {
  title: string;
  selected?: boolean;
  onPress: () => void;
  icon?: IconName;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      {...controlAccessibilityProps({ selected: !!selected })}
      style={({ pressed }) => [
        {
          paddingHorizontal: 15,
          paddingVertical: 9,
          minHeight: 44,
          borderRadius: 24,
          backgroundColor: selected ? C.ink : C.paper,
          borderWidth: 1,
          borderColor: selected ? C.ink : C.controlBorder,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon && (
        <Icon name={icon} size={15} color={selected ? C.onInk : C.secondary} />
      )}
      <T
        style={{
          fontSize: 12,
          fontWeight: "600",
          lineHeight: 18,
          color: selected ? C.onInk : C.secondary,
        }}
      >
        {title}
      </T>
    </Pressable>
  );
}
export type InputProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  label?: string;
  secureTextEntry?: boolean;
  accessibilityLabel?: string;
  style?: React.ComponentPropsWithoutRef<typeof TextInput>["style"];
} & Omit<
  React.ComponentPropsWithoutRef<typeof TextInput>,
  | "value"
  | "onChangeText"
  | "placeholder"
  | "multiline"
  | "secureTextEntry"
  | "accessibilityLabel"
  | "style"
>;

type InputRef = TextInputInstance;
export const Input = React.forwardRef<InputRef, InputProps>(function Input(
  {
    value,
    onChangeText,
    placeholder,
    multiline,
    label,
    secureTextEntry,
    accessibilityLabel,
    style,
    onFocus,
    onBlur,
    ...inputProps
  },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const resolvedAccessibilityLabel = accessibilityLabel ?? label ?? placeholder;
  return (
    <View style={{ gap: 7 }}>
      {label && (
        <T style={{ fontSize: 12, fontWeight: "700", color: C.secondary }}>
          {label}
        </T>
      )}
      <TextInput
        ref={ref}
        {...inputProps}
        value={value}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel={resolvedAccessibilityLabel}
        placeholderTextColor={inputProps.placeholderTextColor ?? C.secondary}
        multiline={multiline}
        secureTextEntry={secureTextEntry}
        style={[
          {
            backgroundColor: C.bg,
            padding: 14,
            borderWidth: 1,
            borderColor: C.controlBorder,
            borderRadius: 12,
            color: C.ink,
            fontSize: 16,
            lineHeight: 22,
            minHeight: multiline ? 110 : 48,
            textAlignVertical: multiline ? "top" : "center",
          },
          style,
          {
            borderColor: focused
              ? C.action
              : inputProps.editable === false
                ? C.border
                : C.controlBorder,
            borderWidth: focused ? 2 : 1,
            padding: focused ? 13 : 14,
            ...controlFocusStyle(focused, Platform.OS),
          },
        ]}
      />
    </View>
  );
});
export function Empty({
  icon = "planet-outline",
  title,
  text,
  action,
  onAction,
  actionLoading = false,
  actionDisabled = false,
  headingLevel = 1,
}: {
  icon?: IconName;
  title: string;
  text: string;
  action?: string;
  onAction?: () => void;
  actionLoading?: boolean;
  actionDisabled?: boolean;
  headingLevel?: 1 | 2 | 3;
}) {
  return (
    <View
      style={{
        alignItems: "center",
        paddingVertical: 32,
        paddingHorizontal: 16,
        gap: 12,
      }}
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
        <Icon name={icon} size={28} color={C.coral} />
      </View>
      <Heading
        level={headingLevel}
        style={{ fontSize: 19, fontWeight: "700", textAlign: "center" }}
      >
        {title}
      </Heading>
      <T style={{ color: C.secondary, textAlign: "center", maxWidth: 330 }}>
        {text}
      </T>
      {action && onAction && (
        <Button
          title={action}
          onPress={onAction}
          loading={actionLoading}
          disabled={actionDisabled}
          style={{ marginTop: 8 }}
        />
      )}
    </View>
  );
}
export function Loading() {
  return (
    <View style={{ paddingVertical: 45, alignItems: "center", gap: 12 }}>
      <ActivityIndicator color={C.coral} />
      <T style={{ color: C.secondary, fontSize: 12 }}>
        {t("shell.bringingYourWorldTogether")}
      </T>
    </View>
  );
}
export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  card: {
    backgroundColor: C.paper,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
  },
  title: {
    fontSize: 29,
    lineHeight: 36,
    fontWeight: "800",
    letterSpacing: -1.2,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700",
    letterSpacing: 1.1,
    color: C.muted,
  },
  divider: { height: 1, backgroundColor: C.border },
});
export const photo = {
  mountains: "/starter/mountains.jpg",
  lake: "/starter/lake.jpg",
  coffee: "/starter/coffee.jpeg",
};
export function ago(date: string) {
  return formatRelativeTime(date);
}
