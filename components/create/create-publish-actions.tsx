import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, C, s, T } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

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
              (!canReconcileStory && !!publicationIssue) ||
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
          (!canReconcileStory && !!publicationIssue) ||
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
              : t("create.preparingAndUploadingEncryptedMedia")
          }
          tone="info"
        />
      )}
      <T style={{ color: C.muted, fontSize: 12, textAlign: "center" }}>
        {t("create.aKindWordGoesALong")}
      </T>
    </>
  );
}
