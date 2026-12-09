import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, C, s, T } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";
import {
  cancelActiveUpload,
  useUploadProgress,
} from "../../lib/upload-progress";

export function CreatePublishActions({
  canReconcileStory,
  creationIssue,
  isPublishing,
  mode,
  publicationIssue,
  publish,
  publishStage,
  publishUncertain,
  recipientAllowsPublish,
  storyIssue,
  visiblePublishError,
}: Pick<
  CreateComposer,
  | "canReconcileStory"
  | "creationIssue"
  | "isPublishing"
  | "mode"
  | "publicationIssue"
  | "publish"
  | "publishStage"
  | "publishUncertain"
  | "recipientAllowsPublish"
  | "storyIssue"
  | "visiblePublishError"
>) {
  const upload = useUploadProgress();
  return (
    <>
      {visiblePublishError && (
        <View style={[s.card, { padding: 14, gap: 10 }]}>
          <StatusMessage
            message={visiblePublishError}
            tone="error"
            style={{ fontSize: 13, lineHeight: 19 }}
          />
          <Button
            title={t("create.retryPublication")}
            secondary
            disabled={
              isPublishing ||
              !!publicationIssue ||
              (!canReconcileStory && (!!storyIssue || !recipientAllowsPublish))
            }
            onPress={publish}
          />
        </View>
      )}
      <Button
        title={
          mode === "post"
            ? publishUncertain
              ? t("create.retryPublication")
              : t("create.publishYourMoment")
            : mode === "story"
              ? publishUncertain
                ? t("create.retryPublication")
                : t("create.publishYourStory")
              : mode === "circle"
                ? t("create.createYourCircle")
                : t("create.startLiveSession")
        }
        icon={mode === "live" ? "radio-outline" : "arrow-up-outline"}
        loading={isPublishing}
        disabled={
          !!publicationIssue ||
          isPublishing ||
          (!canReconcileStory &&
            (!!creationIssue || !!storyIssue || !recipientAllowsPublish))
        }
        onPress={publish}
      />
      {isPublishing && (
        <StatusMessage
          message={
            publishStage === "publishing"
              ? mode === "story"
                ? t("create.publishingYourStory")
                : t("create.publishingYourMoment")
              : upload
                ? upload.indeterminate || upload.progress <= 0
                  ? t("create.uploadingMedia")
                  : t("create.uploadingMediaPercent", {
                      percent: Math.round(upload.progress * 100),
                    })
                : t("create.preparingAndUploadingEncryptedMedia")
          }
          tone="info"
        />
      )}
      {isPublishing && publishStage !== "publishing" && upload && (
        <Button
          title={t("create.cancelUpload")}
          secondary
          onPress={cancelActiveUpload}
        />
      )}
      <T style={{ color: C.muted, fontSize: 12, textAlign: "center" }}>
        {t("create.aKindWordGoesALong")}
      </T>
    </>
  );
}
