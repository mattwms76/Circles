import { View } from "react-native";
import { T } from "./circles-ui";
import { foregroundOnFill } from "../lib/ui-accessibility";

/** Colour field and initial used when a circle has no cover, or the cover fails to load. */
export function CircleCoverMark({
  name,
  fill,
  aspectRatio,
}: {
  name: string;
  fill: string;
  /** Omit when the mark is filling an image frame that already has a size. */
  aspectRatio?: number;
}) {
  const initial = (name.trim()[0] || "C").toUpperCase();
  return (
    <View
      style={{
        width: "100%",
        aspectRatio,
        flexGrow: aspectRatio === undefined ? 1 : undefined,
        backgroundColor: fill,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T
        style={{
          fontSize: 34,
          fontWeight: "800",
          color: foregroundOnFill(fill),
          opacity: 0.9,
        }}
      >
        {initial}
      </T>
    </View>
  );
}
