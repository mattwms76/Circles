import { ScrollView, View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { Button, C, s, T } from "@/components/circles-ui";
import { ComposerPill } from "../composer-pill";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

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
          <T style={s.eyebrow}>WHAT BRINGS YOU TOGETHER?</T>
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
                title={item}
                selected={category === item}
                onPress={() => changeCategory(item)}
                disabled={isDraftLocked}
              />
            ))}
          </View>
          <T style={s.eyebrow}>WHO CAN JOIN?</T>
          <View style={[s.row, { gap: 9, flexWrap: "wrap" }]}>
            <ComposerPill
              title="Public · anyone can join"
              icon="globe-outline"
              selected={privacy === "public"}
              onPress={() => changePrivacy("public")}
              disabled={isDraftLocked}
              privacyPill
            />
            <ComposerPill
              title="Private · approval needed"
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
          <T style={s.eyebrow}>SHARE WITH</T>
          <ScrollView
            showsVerticalScrollIndicator={false}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <ComposerPill
              title={mode === "story" ? "All signed-in people" : "Everyone"}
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
              Audience: all signed-in people. Guests cannot watch stories.
            </T>
          )}
          {recipient.kind === "selected" && (
            <T style={{ color: C.secondary, fontSize: 12 }}>
              Selected circle: {recipient.name}.
              {mode === "story"
                ? " Only approved circle members can watch."
                : ""}
            </T>
          )}
          {recipient.kind === "resolving" && (
            <StatusMessage
              message="Finding your selected circle…"
              tone="info"
              testID="create-recipient-status"
            />
          )}
          {recipient.kind === "error" && (
            <View style={{ gap: 10 }}>
              <StatusMessage
                message={
                  mode === "story"
                    ? "Couldn't load the selected circle. Retry or explicitly choose All signed-in people."
                    : "Couldn't load the selected circle. Retry or choose Everyone."
                }
                tone="error"
                testID="create-recipient-status"
              />
              <Button
                title="Retry selected circle"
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
                  ? "Selected circle is unavailable. Choose All signed-in people or another approved circle; your selected audience has not changed."
                  : "Selected circle is unavailable. Choose Everyone or another circle."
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
