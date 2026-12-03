import { ScreenMetadata } from "@/components/screen-metadata";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";

import {
  formatThemeLabPreviewTokenName,
  getThemeLabPreviewSchemeToggleColors,
  themeLabPreviewActions,
  themeLabPreviewPalettes,
  themeLabPreviewSchemes,
  themeLabPreviewTokenNames,
  type ThemeLabPreviewPalette,
  type ThemeLabPreviewScheme,
  type ThemeLabPreviewTokenName,
} from "@/lib/batch5-theme-lab";
import { t } from "../../lib/i18n";
import { PseudoLocaleToggle } from "../../components/dev/pseudo-locale-toggle";
import { useLocale } from "../../lib/i18n/use-locale";

function ColorSwatch({
  name,
  palette,
}: {
  name: ThemeLabPreviewTokenName;
  palette: ThemeLabPreviewPalette;
}) {
  const value = palette[name];

  return (
    <View style={[styles.swatch, { borderColor: palette.border }]}>
      <View style={styles.swatchHeading}>
        <View
          style={[
            styles.swatchColor,
            { backgroundColor: value, borderColor: palette.border },
          ]}
        />
        <Text style={[styles.swatchName, { color: palette.foreground }]}>
          {formatThemeLabPreviewTokenName(name)}
        </Text>
      </View>
      <Text style={[styles.swatchValue, { color: palette.muted }]}>
        {value}
      </Text>
    </View>
  );
}

export default function ThemeLabScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const [pressCount, setPressCount] = useState(0);
  const [lastAction, setLastAction] = useState(() =>
    t("dev.noPreviewActionsYet"),
  );
  const [previewScheme, setPreviewScheme] =
    useState<ThemeLabPreviewScheme>("light");
  const palette = themeLabPreviewPalettes[previewScheme];

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScreenMetadata title={t("dev.themeLab")} />
      <StatusBar style={previewScheme === "dark" ? "light" : "dark"} />
      <SafeAreaView
        edges={["top", "bottom", "left", "right"]}
        style={[styles.safeArea, { backgroundColor: palette.background }]}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Text
                accessibilityRole="header"
                {...{ "aria-level": 1 }}
                style={[styles.title, { color: palette.foreground }]}
              >
                {t("dev.themeLab")}
              </Text>
              <Text style={[styles.body, { color: palette.muted }]}>
                {t("dev.previewPalettesOnlyWithinThemeLab")}
              </Text>
            </View>

            <PseudoLocaleToggle palette={palette} />

            <View
              accessibilityLabel={t("dev.themeLabPreviewPalette")}
              accessibilityRole="radiogroup"
              style={styles.schemeGroup}
            >
              {themeLabPreviewSchemes.map((scheme) => {
                const toggleColors = getThemeLabPreviewSchemeToggleColors(
                  previewScheme,
                  scheme,
                );
                const displayName =
                  scheme === "light" ? t("dev.light") : t("dev.dark");

                return (
                  <Pressable
                    key={scheme}
                    accessibilityHint={t("dev.changesThePreviewInThemeLab")}
                    accessibilityLabel={t("dev.previewPalette", {
                      displayName,
                    })}
                    accessibilityRole="radio"
                    {...controlAccessibilityProps(
                      {
                        checked: toggleColors.isSelected,
                        selected: toggleColors.isSelected,
                      },
                      "radio",
                    )}
                    onPress={() => {
                      setPreviewScheme(scheme);
                      setLastAction(
                        t("dev.selectedPreviewPalette", { displayName }),
                      );
                    }}
                    style={({ pressed }) => [
                      styles.schemeToggle,
                      {
                        backgroundColor: toggleColors.backgroundColor,
                        borderColor: toggleColors.borderColor,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.schemeToggleTitle,
                        { color: toggleColors.titleColor },
                      ]}
                    >
                      {t("dev.preview", { displayName })}
                    </Text>
                    <Text
                      style={[
                        styles.schemeToggleSubtitle,
                        { color: toggleColors.subtitleColor },
                      ]}
                    >
                      {t("dev.scopedTokenSet")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={[
                styles.section,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                style={[styles.sectionTitle, { color: palette.foreground }]}
              >
                {t("dev.previewActionTokens")}
              </Text>
              <Text style={[styles.body, { color: palette.muted }]}>
                {t("dev.theseControlsUseTheSelectedScoped")}
              </Text>

              <View style={styles.actionGroup}>
                {themeLabPreviewActions.map((action) => (
                  <Pressable
                    key={action.label}
                    accessibilityHint={t("dev.recordsALocalThemeLabPreview")}
                    accessibilityLabel={t("dev.previewToken", {
                      label: action.label,
                    })}
                    accessibilityRole="button"
                    onPress={() => {
                      setPressCount((count) => count + 1);
                      setLastAction(
                        t("dev.previewedToken", { label: action.label }),
                      );
                    }}
                    style={({ pressed }) => [
                      styles.tokenAction,
                      {
                        backgroundColor: palette[action.background],
                        borderColor: palette.border,
                        borderWidth: action.background === "surface" ? 1 : 0,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tokenActionLabel,
                        { color: palette[action.foreground] },
                      ]}
                    >
                      {action.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View
                style={[
                  styles.previewDetails,
                  {
                    backgroundColor: palette.background,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.previewDetailsTitle,
                    { color: palette.foreground },
                  ]}
                >
                  {t("dev.scopedPreviewDetails")}
                </Text>
                <Text
                  style={[
                    styles.body,
                    styles.shrinkableText,
                    { color: palette.muted },
                  ]}
                >
                  {t("dev.previewInteractions", { pressCount })}
                </Text>
                <Text
                  style={[
                    styles.body,
                    styles.shrinkableText,
                    { color: palette.muted },
                  ]}
                >
                  {t("dev.lastAction", { lastAction })}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.section,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                style={[styles.sectionTitle, { color: palette.foreground }]}
              >
                {t("dev.scopedPaletteValues")}
              </Text>
              <Text style={[styles.body, { color: palette.muted }]}>
                {t("dev.liveValuesForTheSelectedTheme")}
              </Text>
              <View style={styles.swatchList}>
                {themeLabPreviewTokenNames.map((name) => (
                  <ColorSwatch key={name} name={name} palette={palette} />
                ))}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    alignSelf: "center",
    gap: 16,
    maxWidth: 960,
    padding: 20,
    paddingBottom: 32,
    width: "100%",
  },
  header: {
    gap: 6,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    lineHeight: 34,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
  schemeGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  schemeToggle: {
    borderRadius: 16,
    borderWidth: 1,
    flexBasis: 144,
    flexGrow: 1,
    gap: 4,
    justifyContent: "center",
    minHeight: 96,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  schemeToggleTitle: {
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 22,
  },
  schemeToggleSubtitle: {
    fontSize: 12,
    lineHeight: 18,
  },
  section: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 25,
  },
  actionGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  tokenAction: {
    alignItems: "center",
    borderRadius: 999,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  tokenActionLabel: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
  },
  previewDetails: {
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
    marginTop: 8,
    padding: 16,
  },
  previewDetailsTitle: {
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 22,
  },
  shrinkableText: {
    flexShrink: 1,
  },
  swatchList: {
    gap: 8,
    marginTop: 4,
  },
  swatch: {
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  swatchHeading: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 12,
    minWidth: 0,
  },
  swatchColor: {
    borderRadius: 12,
    borderWidth: 1,
    height: 24,
    width: 24,
  },
  swatchName: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
  },
  swatchValue: {
    flexShrink: 1,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontSize: 12,
    lineHeight: 18,
    marginLeft: 8,
    textAlign: "right",
  },
});
