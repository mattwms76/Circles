import { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";

import { assetBase64, supportedMime } from "../../lib/media";
import { displayUri } from "../../lib/display-uri";
import { t } from "../../lib/i18n";
import { trpc } from "../../lib/trpc";
import { SPACE } from "../../lib/ui-scales";
import { Button, C, T } from "../circles-ui";
import { StatusMessage } from "../status-message";

/** Picks and uploads one profile image. The saved URL is only applied when the profile is saved. */
export function ProfileImageField({
  label,
  currentUri,
  height,
  onUploaded,
}: {
  label: string;
  currentUri?: string | null;
  height: number;
  onUploaded: (url: string) => void;
}) {
  const upload = trpc.social.upload.useMutation();
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose() {
    setBusy(true);
    setError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        base64: true,
        allowsEditing: true,
      });
      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset) return;
      const mimeType = supportedMime(asset);
      if (mimeType === "video/mp4") {
        setError(t("profile.chooseAPhotoNotAVideo"));
        return;
      }
      const uploaded = await upload.mutateAsync({
        base64: await assetBase64(asset),
        mimeType,
      });
      setPreviewUri(asset.uri);
      onUploaded(uploaded.url);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : t("profile.couldntUploadThatPhoto"),
      );
    } finally {
      setBusy(false);
    }
  }

  const shown = previewUri ?? currentUri;
  return (
    <View style={{ gap: SPACE[8] }}>
      <T variant="meta" style={{ color: C.muted }}>
        {label}
      </T>
      {shown ? (
        <Image
          accessible={false}
          source={{ uri: previewUri ?? displayUri(shown) }}
          style={{
            width: "100%",
            height,
            borderRadius: 12,
            backgroundColor: C.sage,
          }}
          contentFit="cover"
        />
      ) : null}
      <Button
        title={t("profile.changeLabel", { label })}
        secondary
        onPress={choose}
        loading={busy}
      />
      <StatusMessage message={error} tone="error" />
    </View>
  );
}
