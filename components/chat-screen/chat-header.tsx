import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, ScrollView, View } from "react-native";
import { SafetyActions } from "@/components/safety-actions";
import { ReportButton } from "@/components/report-controls";
import { SPACE } from "../../lib/ui-scales";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import { C, Icon, IconButton, s, T } from "@/components/circles-ui";
import { webLongTextWrap } from "../chat-media-parts";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";

export function ChatHeader({
  authorizedConversation,
  compactThread,
  identityExpanded,
  router,
  setIdentityExpanded,
}: Pick<
  ChatScreenModel,
  | "authorizedConversation"
  | "compactThread"
  | "identityExpanded"
  | "router"
  | "setIdentityExpanded"
>) {
  return (
    <>
      <View
        style={[
          s.row,
          {
            gap: SPACE[12],
            paddingHorizontal: compactThread ? SPACE[14] : SPACE[20],
            paddingVertical: SPACE[12],
            borderBottomWidth: 1,
            borderColor: C.border,
          },
        ]}
      >
        {/* On narrow layouts the shell header already shows the one back control. */}
        <InPageBackControl>
          <IconButton
            icon="arrow-back"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/messages")
            }
            label="Back to inbox"
          />
        </InPageBackControl>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${identityExpanded ? "Hide" : "Show"} full conversation name: ${authorizedConversation?.name || "Your conversation"}`}
          {...controlAccessibilityProps({ expanded: identityExpanded })}
          onPress={() => setIdentityExpanded((expanded) => !expanded)}
          style={{ flex: 1, minWidth: 0, minHeight: 44, gap: SPACE[4] }}
        >
          <T
            variant="cardTitle"
            accessibilityRole="header"
            accessibilityLabel={
              authorizedConversation?.name || "Your conversation"
            }
            {...{ "aria-level": 1 }}
            numberOfLines={2}
            ellipsizeMode="tail"
            style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
          >
            {authorizedConversation?.name || "Your conversation"}
          </T>
          <T variant="meta" style={{ color: C.muted }}>
            Private conversation
          </T>
          <View style={[s.row, { gap: SPACE[4] }]}>
            <T variant="meta" style={{ color: C.action }}>
              {identityExpanded ? "Hide full name" : "Show full name"}
            </T>
            <Icon
              name={identityExpanded ? "chevron-up" : "chevron-down"}
              size={12}
              color={C.action}
            />
          </View>
        </Pressable>
        {!compactThread && (
          <Icon name="chatbubbles-outline" color={C.green} size={23} />
        )}
      </View>
      {authorizedConversation?.kind === "direct" &&
        authorizedConversation.otherUserId != null && (
          <View
            style={{
              paddingHorizontal: compactThread ? SPACE[14] : SPACE[20],
              paddingVertical: SPACE[8],
              borderBottomWidth: 1,
              borderColor: C.border,
            }}
          >
            <SafetyActions
              targetUserId={authorizedConversation.otherUserId}
              targetName={authorizedConversation.name}
              onChanged={(change) => {
                if (change === "blocked") router.replace("/messages");
              }}
            >
              <ReportButton
                targetType="user"
                targetId={authorizedConversation.otherUserId}
                targetLabel={authorizedConversation.name}
              />
            </SafetyActions>
          </View>
        )}
      {identityExpanded && (
        <ScrollView
          style={{ maxHeight: 160, flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ padding: SPACE[16], gap: SPACE[8] }}
          keyboardShouldPersistTaps="handled"
        >
          <T variant="eyebrow" style={{ color: C.muted }}>
            FULL CONVERSATION NAME
          </T>
          <T
            variant="bodyStrong"
            style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
          >
            {authorizedConversation?.name || "Your conversation"}
          </T>
        </ScrollView>
      )}
    </>
  );
}
