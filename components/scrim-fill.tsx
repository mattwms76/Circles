import { View } from "react-native";
import { C } from "../lib/circles-theme";

/**
 * Dims the screen behind a modal. A separate layer so the ink token can be
 * translucent without fading the dialog on top of it.
 */
export function ScrimFill() {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: C.ink,
        opacity: 0.53,
      }}
    />
  );
}
