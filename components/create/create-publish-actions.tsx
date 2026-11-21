import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, C, s, T } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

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
            title="Retry publication"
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
              ? "Retry publication"
              : "Publish your moment"
            : mode === "story"
              ? publishUncertain
                ? "Retry publication"
                : "Publish your story"
              : mode === "circle"
                ? "Create your circle"
                : "Start live session"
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
                ? "Publishing your story…"
                : "Publishing your moment…"
              : "Preparing and uploading encrypted media…"
          }
          tone="info"
        />
      )}
      <T style={{ color: C.muted, fontSize: 12, textAlign: "center" }}>
        A kind word goes a long way. Keep your circle welcoming.
      </T>
    </>
  );
}
