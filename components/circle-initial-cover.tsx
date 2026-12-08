import { View } from "react-native";
import { C, T } from "./circles-ui";
import { fillNeedsDarkInk } from "../lib/ui-accessibility";

/** Colour and initial for a circle with no cover, or one whose cover failed to load. */
export function CircleInitialCover({
  name,
  color,
  aspectRatio,
}: {
  name: string;
  color: string;
  /** Set when this view owns the frame. Omit when it fills an image fallback. */
  aspectRatio?: number;
}) {
  const fill = color || C.soft;
  const initial = (name.trim()[0] ?? "C").toUpperCase();
  return (
    <View
      accessible={false}
      style={{
        width: "100%",
        backgroundColor: fill,
        ...(aspectRatio === undefined ? { height: "100%" } : { aspectRatio }),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T
        style={{
          fontSize: 34,
          fontWeight: "800",
          color: fillNeedsDarkInk(fill) ? C.ink : C.onInk,
          opacity: 0.9,
        }}
      >
        {initial}
      </T>
    </View>
  );
}
