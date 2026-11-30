import { Platform, Text, View } from "react-native";

/**
 * Shown only in preview builds (EXPO_PUBLIC_PREVIEW_BANNER=1 at export time). Testers
 * reaching a preview should know sign-in and live features may not be connected yet, so a
 * 503 or an empty screen is not read as an app bug.
 */
export function PreviewBanner() {
  if (process.env.EXPO_PUBLIC_PREVIEW_BANNER !== "1") return null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: "#FFF4E5",
        borderBottomWidth: 1,
        borderBottomColor: "#F5C77E",
        paddingVertical: 8,
        paddingHorizontal: 16,
      }}
    >
      <Text style={{ color: "#7A4A00", fontSize: 13, textAlign: "center" }}>
        {Platform.OS === "web"
          ? "Preview build. Sign-in and some features are still being connected, so you may see empty screens or errors."
          : "Preview build. Sign-in and some features are still being connected."}
      </Text>
    </View>
  );
}
