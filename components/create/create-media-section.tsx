import { SPACE } from "../../lib/ui-scales";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { View, Pressable, Platform, ScrollView } from "react-native";
import { Image } from "@/components/media-image";
import { Button, C, Icon, s, T } from "@/components/circles-ui";
import { RecordedVideoPreview } from "@/components/recorded-video-preview";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

export function CreateMediaSection({
  asset,
  clearSelectedMedia,
  creationIssue,
  draftEditingLocked,
  extraAssets,
  foreground,
  isDraftLocked,
  maxUploadMb,
  mode,
  pickMedia,
  recordVideo,
  recordedDraft,
  recorderScope,
  removeExtraAsset,
  retakeRecordedVideo,
}: Pick<
  CreateComposer,
  | "asset"
  | "clearSelectedMedia"
  | "creationIssue"
  | "draftEditingLocked"
  | "extraAssets"
  | "foreground"
  | "isDraftLocked"
  | "maxUploadMb"
  | "mode"
  | "pickMedia"
  | "recordVideo"
  | "recordedDraft"
  | "recorderScope"
  | "removeExtraAsset"
  | "retakeRecordedVideo"
>) {
  return (
    <>
      {(mode === "post" || mode === "story") && Platform.OS !== "web" && (
        <View style={{ gap: SPACE[10] }}>
          <Button
            title={t("create.recordVideo")}
            icon="videocam-outline"
            secondary
            disabled={isDraftLocked || !!creationIssue || !foreground}
            onPress={recordVideo}
          />
          <T variant="meta" style={{ color: C.secondary }}>
            {t("create.n30sOr60s720pWhereSupported", {
              value: Math.min(20, maxUploadMb),
            })}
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
              {t("create.sMib", {
                value: (recordedDraft.durationMs / 1000).toFixed(1),
                width: recordedDraft.width,
                height: recordedDraft.height,
                value2: (recordedDraft.fileSize / (1024 * 1024)).toFixed(1),
              })}
            </T>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Button
              title={t("create.changeVideo")}
              secondary
              disabled={isDraftLocked}
              onPress={pickMedia}
            />
            {recordedDraft && Platform.OS !== "web" && (
              <Button
                title={t("create.retakeVideo")}
                secondary
                disabled={isDraftLocked}
                onPress={retakeRecordedVideo}
              />
            )}
            <Button
              title={t("create.removeVideo")}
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
              ? t("create.changeSelectedPhoto")
              : t("create.add", {
                  value:
                    mode === "circle" ? "a cover photo" : "a photo or video",
                })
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
                style={{ width: "100%", aspectRatio: 1.38 }}
                contentFit="cover"
              />
              <T style={{ padding: 12, color: C.action, fontSize: 12 }}>
                {t("create.changePhoto")}
              </T>
            </>
          ) : (
            <>
              <Icon name="images-outline" color={C.action} size={27} />
              <T style={{ fontWeight: "600", color: C.action }}>
                {t("create.add2")}{" "}
                {mode === "circle"
                  ? t("create.aCoverPhoto")
                  : t("create.aPhotoOrVideo")}
              </T>
              {(mode === "post" || mode === "story") &&
                Platform.OS === "web" && (
                  <T
                    variant="body"
                    style={{ color: C.secondary, textAlign: "center" }}
                  >
                    {t("create.chooseAPhotoOrExistingMp4")}
                  </T>
                )}
              <T variant="meta" style={{ color: C.muted, textAlign: "center" }}>
                {t("create.jpegPngWebpOrMp4Up", { maxUploadMb })}
              </T>
            </>
          )}
        </Pressable>
      )}
      {mode === "post" &&
        asset &&
        asset.type !== "video" &&
        extraAssets.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              gap: SPACE[10],
              alignItems: "center",
            }}
          >
            {extraAssets.map((extra, index) => (
              <View
                key={`${extra.uri}:${index}`}
                style={{ width: 72, height: 72 }}
              >
                <Image
                  accessible={false}
                  source={{ uri: extra.uri }}
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 12,
                    backgroundColor: C.paper,
                  }}
                  contentFit="cover"
                />
                <Pressable
                  onPress={() => {
                    if (!draftEditingLocked()) removeExtraAsset(index);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t("create.removePhoto")}
                  {...controlAccessibilityProps({ disabled: isDraftLocked })}
                  disabled={isDraftLocked}
                  hitSlop={8}
                  style={{
                    position: "absolute",
                    top: 4,
                    right: 4,
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: C.paper,
                    opacity: isDraftLocked ? 0.55 : 1,
                  }}
                >
                  <Icon name="close" color={C.muted} size={14} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
      {mode !== "live" && asset && asset.type !== "video" && (
        <Button
          title={t("create.removePhoto")}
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
