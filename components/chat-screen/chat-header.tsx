import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { Pressable, ScrollView, View } from "react-native";
import { PersonSafetyMenu } from "@/components/person-safety-menu";
import { SPACE } from "../../lib/ui-scales";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import { C, Icon, IconButton, s, T } from "@/components/circles-ui";
import { webLongTextWrap } from "../chat-media-parts";
import type { ChatScreenModel } from "../../hooks/chat-screen/use-chat-screen";
import { t } from "../../lib/i18n";
import { ChatMuteButton } from "./chat-mute-button";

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
  const isDirect = authorizedConversation?.kind === "direct";
  const directOtherUserId = isDirect
    ? (authorizedConversation?.otherUserId ?? null)
    : null;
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
            label={t("chat.backToInbox")}
          />
        </InPageBackControl>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(
            identityExpanded
              ? "chat.hideFullConversationName"
              : "chat.showFullConversationName",
            {
              name: authorizedConversation?.name || t("chat.yourConversation"),
            },
          )}
          {...controlAccessibilityProps({ expanded: identityExpanded })}
          onPress={() => setIdentityExpanded((expanded) => !expanded)}
          style={{ flex: 1, minWidth: 0, minHeight: 44, gap: SPACE[4] }}
        >
          <T
            variant="cardTitle"
            accessibilityRole="header"
            accessibilityLabel={
              authorizedConversation?.name || t("chat.yourConversation")
            }
            {...{ "aria-level": 1 }}
            numberOfLines={2}
            ellipsizeMode="tail"
            style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
          >
            {authorizedConversation?.name || t("chat.yourConversation")}
          </T>
          {isDirect && (
            <T variant="meta" style={{ color: C.muted }}>
              {t("chat.privateConversation")}
            </T>
          )}
          <View style={[s.row, { gap: SPACE[4] }]}>
            <T variant="meta" style={{ color: C.action }}>
              {identityExpanded
                ? t("chat.hideFullName")
                : t("chat.showFullName")}
            </T>
            <Icon
              name={identityExpanded ? "chevron-up" : "chevron-down"}
              size={12}
              color={C.action}
            />
          </View>
        </Pressable>
        {directOtherUserId != null ? (
          <PersonSafetyMenu
            targetUserId={directOtherUserId}
            targetName={authorizedConversation?.name ?? ""}
            onChanged={(change) => {
              if (change === "blocked") router.replace("/messages");
            }}
          />
        ) : (
          <>
            {authorizedConversation?.kind === "circle" && (
              <ChatMuteButton
                conversationId={authorizedConversation.id}
                muted={authorizedConversation.muted === true}
              />
            )}
            {!compactThread && (
              <Icon name="chatbubbles-outline" color={C.green} size={23} />
            )}
          </>
        )}
      </View>
      {identityExpanded && (
        <ScrollView
          style={{ maxHeight: 160, flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ padding: SPACE[16], gap: SPACE[8] }}
          keyboardShouldPersistTaps="handled"
        >
          <T variant="eyebrow" style={{ color: C.muted }}>
            {t("chat.fullConversationName2")}
          </T>
          <T
            variant="bodyStrong"
            style={[{ maxWidth: "100%", minWidth: 0 }, webLongTextWrap]}
          >
            {authorizedConversation?.name || t("chat.yourConversation")}
          </T>
        </ScrollView>
      )}
    </>
  );
}
