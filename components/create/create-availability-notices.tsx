import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, s } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

export function CreateAvailabilityNotices({
  authenticated,
  creationIssue,
  isDraftLocked,
  isPublishing,
  platformStatus,
  publicationIssue,
  publicationStatus,
  storiesStatus,
  storyIssue,
}: Pick<
  CreateComposer,
  | "authenticated"
  | "creationIssue"
  | "isDraftLocked"
  | "isPublishing"
  | "platformStatus"
  | "publicationIssue"
  | "publicationStatus"
  | "storiesStatus"
  | "storyIssue"
>) {
  return (
    <>
      {creationIssue && authenticated && (
        <View style={[s.card, { padding: 14, gap: 8 }]}>
          <StatusMessage message={creationIssue} tone="error" />
          <Button
            title={t("common.checkAvailability")}
            secondary
            onPress={() => {
              void platformStatus.refetch();
            }}
            disabled={isDraftLocked}
          />
        </View>
      )}
      {publicationIssue && authenticated && (
        <View style={[s.card, { padding: 14, gap: 8 }]}>
          <StatusMessage
            message={publicationIssue}
            tone={
              publicationStatus.isFetching ||
              !publicationStatus.isFetchedAfterMount
                ? "info"
                : "error"
            }
            testID="create-publication-readiness"
          />
          <Button
            title={t("create.checkPublishingAvailability")}
            secondary
            disabled={isPublishing || publicationStatus.isFetching}
            onPress={() => {
              void publicationStatus.refetch();
            }}
          />
        </View>
      )}
      {storyIssue && authenticated && (
        <View style={[s.card, { padding: 14, gap: 8 }]}>
          <StatusMessage
            message={storyIssue}
            tone={
              storiesStatus.isFetching || !storiesStatus.isFetchedAfterMount
                ? "info"
                : "error"
            }
            testID="create-stories-readiness"
          />
          <Button
            title={t("create.checkStoriesAvailability")}
            secondary
            disabled={isPublishing || storiesStatus.isFetching}
            onPress={() => void storiesStatus.refetch()}
          />
        </View>
      )}
    </>
  );
}
