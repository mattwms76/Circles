import { Pressable, Text } from "react-native";
import { styles } from "./stories-viewer-styles";

/**
 * Small stage controls shared by the viewer shell and the playback stage: the authority-error
 * test that decides when a scope has to be re-established, and the pill button both use.
 * Extracted so the two surfaces cannot drift apart.
 */
export function isAuthorityError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("data" in error)) return false;
  const data = error.data;
  return (
    !!data &&
    typeof data === "object" &&
    "code" in data &&
    ["UNAUTHORIZED", "FORBIDDEN", "PRECONDITION_FAILED"].includes(
      String(data.code),
    )
  );
}

export function StageButton({
  label,
  onPress,
  disabled = false,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{children ?? label}</Text>
    </Pressable>
  );
}

