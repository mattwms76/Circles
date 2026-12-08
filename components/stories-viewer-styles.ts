import { StyleSheet } from "react-native";
import { C } from "@/lib/circles-theme";

/**
 * Playback-stage styles for the stories viewer. Extracted from the viewer component so the
 * stage's layout and its behaviour can be read and changed independently.
 */
export const styles = StyleSheet.create({
  // This is a media stage, not an application-wide theme change.
  screen: { flex: 1, backgroundColor: C.ink },
  top: { paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  segments: { flexDirection: "row", gap: 4 },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "#FFFFFF45",
  },
  segmentFill: { height: "100%", backgroundColor: "#FFFFFF" },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  authorCopy: { flex: 1, minWidth: 0 },
  authorName: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
    minWidth: 0,
  },
  subtle: {
    color: "#E3E6E0",
    fontSize: 12,
    lineHeight: 18,
    minWidth: 0,
  },
  stage: { flex: 1, minHeight: 100, marginTop: 10, position: "relative" },
  media: {
    width: "100%",
    height: "100%",
    backgroundColor: C.ink,
    justifyContent: "center",
  },
  textStage: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 24,
  },
  storyText: {
    color: "#FFFFFF",
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "600",
    textAlign: "center",
  },
  tapZones: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tapZone: { width: "24%", height: "100%" },
  loadingMedia: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  footer: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 6 },
  reportPanel: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.92)",
    borderRadius: 12,
    padding: 6,
  },
  captionScroll: { maxHeight: 100 },
  caption: { color: "#FFFFFF", fontSize: 15, lineHeight: 22, paddingBottom: 4 },
  controls: { flexDirection: "row", justifyContent: "space-between", gap: 6 },
  button: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 8,
    backgroundColor: "#FFFFFF18",
  },
  buttonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  notice: { gap: 5, alignItems: "center" },
  statusText: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  stateClose: { alignItems: "flex-end", padding: 12 },
  stateContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
});
