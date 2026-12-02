import { ScrollView, View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, C, s, T } from "@/components/circles-ui";
import { ComposerPill } from "../composer-pill";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";
import { circleCategoryLabel } from "../../lib/i18n/labels";

export function CreateCircleSettings({
  category,
  changeCategory,
  changeCircleId,
  changePrivacy,
  circleId,
  circles,
  isDraftLocked,
  isPublishing,
  mode,
  privacy,
  recipient,
  recipientCanRetry,
  visibleCircles,
}: Pick<
  CreateComposer,
  | "category"
  | "changeCategory"
  | "changeCircleId"
  | "changePrivacy"
  | "circleId"
  | "circles"
  | "isDraftLocked"
  | "isPublishing"
  | "mode"
  | "privacy"
  | "recipient"
  | "recipientCanRetry"
  | "visibleCircles"
>) {
  return (
    <>
      {mode === "circle" ? (
        <>
          <T style={s.eyebrow}>{t("create.whatBringsYouTogether")}</T>
          <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
            {[
              "Lifestyle",
              "Outdoors",
              "Design",
              "Photography",
              "Fitness",
              "Music",
              "Food",
            ].map((item) => (
              <ComposerPill
                key={item}
                title={circleCategoryLabel(item)}
                selected={category === item}
                onPress={() => changeCategory(item)}
                disabled={isDraftLocked}
              />
            ))}
          </View>
          <T style={s.eyebrow}>{t("create.whoCanJoin")}</T>
          <View style={[s.row, { gap: 9, flexWrap: "wrap" }]}>
            <ComposerPill
              title={t("create.publicAnyoneCanJoin")}
              icon="globe-outline"
              selected={privacy === "public"}
              onPress={() => changePrivacy("public")}
              disabled={isDraftLocked}
              privacyPill
            />
            <ComposerPill
              title={t("create.privateApprovalNeeded")}
              icon="lock-closed-outline"
              selected={privacy === "private"}
              onPress={() => changePrivacy("private")}
              disabled={isDraftLocked}
              privacyPill
            />
          </View>
        </>
      ) : (
        <>
          <T style={s.eyebrow}>{t("create.shareWith")}</T>
          <ScrollView
            showsVerticalScrollIndicator={false}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <ComposerPill
              title={
                mode === "story"
                  ? t("create.allSignedInPeople")
                  : t("create.everyone")
              }
              selected={!circleId}
              onPress={() => changeCircleId(undefined)}
              disabled={isDraftLocked}
            />
            {visibleCircles
              ?.filter((item) => item.joined)
              .map((item) => (
                <ComposerPill
                  key={item.id}
                  title={item.name}
                  selected={circleId === item.id}
                  onPress={() => changeCircleId(item.id)}
                  disabled={isDraftLocked}
                />
              ))}
          </ScrollView>
          {mode === "story" && recipient.kind === "everyone" && (
            <T variant="meta" style={{ color: C.secondary }}>
              {t("create.audienceAllSignedInPeopleGuests")}
            </T>
          )}
          {recipient.kind === "selected" && (
            <T style={{ color: C.secondary, fontSize: 12 }}>
              {t("create.selectedCircle", { name: recipient.name })}
              {mode === "story"
                ? t("create.onlyApprovedCircleMembersCanWatch")
                : ""}
            </T>
          )}
          {recipient.kind === "resolving" && (
            <StatusMessage
              message={t("create.findingYourSelectedCircle")}
              tone="info"
              testID="create-recipient-status"
            />
          )}
          {recipient.kind === "error" && (
            <View style={{ gap: 10 }}>
              <StatusMessage
                message={
                  mode === "story"
                    ? t("create.couldntLoadTheSelectedCircleRetry")
                    : t("create.couldntLoadTheSelectedCircleRetry2")
                }
                tone="error"
                testID="create-recipient-status"
              />
              <Button
                title={t("create.retrySelectedCircle")}
                secondary
                disabled={isPublishing || !recipientCanRetry}
                onPress={() => {
                  void circles.refetch();
                }}
              />
            </View>
          )}
          {recipient.kind === "unavailable" && (
            <StatusMessage
              message={
                mode === "story"
                  ? t("create.selectedCircleIsUnavailableChooseAll")
                  : t("create.selectedCircleIsUnavailableChooseEveryone")
              }
              tone="error"
              testID="create-recipient-status"
            />
          )}
        </>
      )}
    </>
  );
}
