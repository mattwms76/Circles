import { Pressable, StyleSheet, Text, View } from "react-native";

import { controlAccessibilityProps } from "../../lib/control-accessibility";
import {
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  isPseudoLocaleAvailable,
  setLocale,
  t,
} from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

type PseudoLocaleTogglePalette = {
  border: string;
  controlBorder: string;
  foreground: string;
  muted: string;
  surface: string;
};

/**
 * Development-only switch to the accented, lengthened pseudo-locale (en-XA).
 * Text that stays plain English while it is on has not been moved into the
 * catalog; lengthened copy shows where layouts clip or overflow.
 */
export function PseudoLocaleToggle({
  palette,
}: {
  palette: PseudoLocaleTogglePalette;
}) {
  const locale = useLocale();
  if (!isPseudoLocaleAvailable()) return null;
  const enabled = locale === PSEUDO_LOCALE;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <Pressable
        accessibilityHint={t("dev.pseudoLocaleHint")}
        accessibilityLabel={t("dev.pseudoLocale")}
        accessibilityRole="switch"
        {...controlAccessibilityProps({ checked: enabled }, "switch")}
        onPress={() => setLocale(enabled ? SOURCE_LOCALE : PSEUDO_LOCALE)}
        style={({ pressed }) => [
          styles.toggle,
          {
            borderColor: palette.controlBorder,
            transform: [{ scale: pressed ? 0.99 : 1 }],
          },
        ]}
      >
        <Text style={[styles.title, { color: palette.foreground }]}>
          {t("dev.pseudoLocale")}
        </Text>
        <Text style={[styles.body, { color: palette.muted }]}>
          {enabled ? t("dev.pseudoLocaleOn") : t("dev.pseudoLocaleOff")}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
  },
  toggle: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
    minHeight: 64,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
});
