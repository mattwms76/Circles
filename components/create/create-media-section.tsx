import { SPACE } from "../../lib/ui-scales";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { View, Pressable, Platform } from "react-native";
import { Image } from "@/components/media-image";
import { Button, C, Icon, s, T } from "@/components/circles-ui";
import { RecordedVideoPreview } from "@/components/recorded-video-preview";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateMediaSection({
  asset,
  clearSelectedMedia,
  creationIssue,
  draftEditingLocked,
  foreground,
  isDraftLocked,
  maxUploadMb,
  mode,
  pickMedia,
  recordVideo,
  recordedDraft,
  recorderScope,
  retakeRecordedVideo,
}: Pick<
  CreateComposer,
  | "asset"
  | "clearSelectedMedia"
  | "creationIssue"
  | "draftEditingLocked"
  | "foreground"
  | "isDraftLocked"
  | "maxUploadMb"
  | "mode"
  | "pickMedia"
  | "recordVideo"
  | "recordedDraft"
  | "recorderScope"
  | "retakeRecordedVideo"
>) {
  return (
    <>
      {(mode === "post" || mode === "story") && Platform.OS !== "web" && (
        <View style={{ gap: SPACE[10] }}>
          <Button
            title="Record video"
            icon="videocam-outline"
            secondary
            disabled={isDraftLocked || !!creationIssue || !foreground}
            onPress={recordVideo}
          />
          <T variant="meta" style={{ color: C.secondary }}>
            30s or 60s · 720p where supported · up to{" "}
            {Math.min(20, maxUploadMb)} MiB. Capture may stop sooner at the size
            limit.
          </T>
        </View>
      )}
      {mode !== "live" && asset?.type === "video" && (
        <View style={[s.card, { padding: 14, gap: 12 }]}>
          <RecordedVideoPreview
            key={asset.uri}
            uri={asset.uri}
            disabled={isDraftLocked || recorderScope !== null}
          />
          {recordedDraft && (
            <T style={{ fontSize: 12, color: C.secondary }}>
              {(recordedDraft.durationMs / 1000).toFixed(1)}s ·{" "}
              {recordedDraft.width} × {recordedDraft.height} ·{" "}
              {(recordedDraft.fileSize / (1024 * 1024)).toFixed(1)} MiB
            </T>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Button
              title="Change video"
              secondary
              disabled={isDraftLocked}
              onPress={pickMedia}
            />
            {recordedDraft && Platform.OS !== "web" && (
              <Button
                title="Retake video"
                secondary
                disabled={isDraftLocked}
                onPress={retakeRecordedVideo}
              />
            )}
            <Button
              title="Remove video"
              secondary
              disabled={isDraftLocked}
              onPress={() => {
                if (!draftEditingLocked()) clearSelectedMedia();
              }}
            />
          </View>
        </View>
      )}
      {mode !== "live" && asset?.type !== "video" && (
        <Pressable
          onPress={pickMedia}
          accessibilityRole="button"
          accessibilityLabel={
            asset
              ? "Change selected photo"
              : `Add ${mode === "circle" ? "a cover photo" : "a photo or video"}`
          }
          {...controlAccessibilityProps({ disabled: isDraftLocked })}
          disabled={isDraftLocked}
          style={{
            backgroundColor: C.paper,
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: "#CFD3C5",
            borderRadius: 16,
            padding: asset ? 0 : SPACE[24],
            alignItems: "center",
            gap: SPACE[10],
            overflow: "hidden",
            opacity: isDraftLocked ? 0.55 : 1,
          }}
        >
          {asset ? (
            <>
              <Image
                accessible={false}
                source={{ uri: asset.uri }}
                style={{ width: "100%", height: 210 }}
                contentFit="cover"
              />
              <T style={{ padding: 12, color: C.action, fontSize: 12 }}>
                Change photo
              </T>
            </>
          ) : (
            <>
              <Icon name="images-outline" color={C.action} size={27} />
              <T style={{ fontWeight: "600", color: C.action }}>
                Add {mode === "circle" ? "a cover photo" : "a photo or video"}
              </T>
              {(mode === "post" || mode === "story") &&
                Platform.OS === "web" && (
                  <T
                    variant="body"
                    style={{ color: C.secondary, textAlign: "center" }}
                  >
                    Choose a photo or existing MP4.
                  </T>
                )}
              <T variant="meta" style={{ color: C.muted, textAlign: "center" }}>
                JPEG, PNG, WebP or MP4 · up to {maxUploadMb} MiB
              </T>
            </>
          )}
        </Pressable>
      )}
      {mode !== "live" && asset && asset.type !== "video" && (
        <Button
          title="Remove photo"
          secondary
          disabled={isDraftLocked}
          onPress={() => {
            if (!draftEditingLocked()) clearSelectedMedia();
          }}
        />
      )}
    </>
  );
}
