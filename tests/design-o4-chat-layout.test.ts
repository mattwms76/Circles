import { describe, expect, it } from "vitest";
import { TYPE, SPACE } from "../lib/ui-scales";
import { visibleUnreadCount } from "../lib/messaging-state";
import { chatScreenSource } from "./helpers/chat-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

// The chat screen and the parts split out of it are one contract.
const chat = [
  chatScreenSource(),
  readLocalizedSource("components/chat-media-parts.tsx", "utf8"),
  readLocalizedSource("components/chat-guard-recovery.tsx", "utf8"),
].join("\n");
const inbox = sourceWithDataHooks("app/(tabs)/messages.tsx");

describe("o4 chat and inbox design contracts (source, not native rendering)", () => {
  it("bounds both the bubble and message text and wraps web tokens without hiding or truncating messages", () => {
    const bubble = chat.slice(
      chat.indexOf("backgroundColor: own ?"),
      chat.indexOf("{!!message.text"),
    );
    const text = chat.slice(
      chat.indexOf("{!!message.text"),
      chat.indexOf("{ago(message.createdAt)}"),
    );
    for (const source of [bubble, text]) {
      expect(source).toContain('maxWidth: "100%"');
      expect(source).toContain("minWidth: 0");
      expect(source).toContain("flexShrink: 1");
      expect(source).not.toContain('overflow: "hidden"');
    }
    // The message body wraps in full. Only the quoted reply preview clamps.
    expect(text).not.toContain("numberOfLines");
    expect(bubble).toContain("numberOfLines={3}");
    expect(chat).toContain(
      'Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {}',
    );
    expect(text).toContain("webLongTextWrap");
    expect(text).toContain('variant="body"');
  });

  it("lets the composer input shrink while retaining fixed 44-point controls and its padded edge", () => {
    const composer = chat.slice(chat.lastIndexOf("<TextInput"));
    expect(composer).toMatch(/flex: 1,\s*minWidth: 0/);
    expect(composer).toContain("borderColor: C.controlBorder");
    expect(composer).toMatch(/width: 44,\s*height: 44,\s*flexShrink: 0/);
    expect(chat).toContain("padding: SPACE[14]");
    expect(chat).toContain("gap: SPACE[8]");
    expect(composer).toContain("maxLength");
  });

  it("uses a two-line title with an exact full accessible name and an explicit scrollable disclosure", () => {
    const header = readLocalizedSource(
      "components/chat-screen/chat-header.tsx",
      "utf8",
    );
    expect(header).toContain("numberOfLines={2}");
    expect(header).toContain('ellipsizeMode="tail"');
    expect(header).toContain("accessibilityLabel={");
    expect(header).toContain(
      'authorizedConversation?.name || "Your conversation"',
    );
    expect(header).toContain("expanded: identityExpanded");
    expect(header).toContain("setIdentityExpanded((expanded) => !expanded)");
    expect(header).toContain("FULL CONVERSATION NAME");
    expect(header).toContain("maxHeight: 160");
    expect(header).toContain("!compactThread");
  });

  it("pads the capped badge at intentional 12/17 leading without changing its exact accessible count", () => {
    expect(inbox).toMatch(
      /borderRadius: 11,\s*minWidth: 22,\s*height: 22,\s*paddingHorizontal: SPACE\[6\]/,
    );
    expect(inbox).toContain('variant="badge"');
    expect(inbox).toContain("lineHeight: 17");
    expect(TYPE.badge.fontSize).toBe(12);
    expect(visibleUnreadCount(12345)).toBe("999+");
    expect(inbox).toContain(
      "accessibilityValue={{ text: accessibility.value }}",
    );
  });

  it("keeps welcoming copy for unpopulated/guest inboxes and compact task chrome for authenticated content", () => {
    expect(inbox).toContain(
      'authState === "authenticated" && items.length > 0',
    );
    expect(inbox).toContain('<Heading variant="title">Messages</Heading>');
    expect(inbox).toContain("{!populatedInbox && (");
    expect(inbox).toContain("A little hello.");
    expect(inbox).toContain("populatedInbox ? SPACE[12] : SPACE[20]");
    expect(inbox).toContain(
      "marginTop: populatedInbox ? SPACE[12] : SPACE[24]",
    );
    expect(inbox).toContain("paddingVertical: SPACE[14]");
  });

  it("anchors incoming avatars above one shared metadata line plus the shared column gap", () => {
    expect(chat).toContain("marginBottom: TYPE.meta.lineHeight + SPACE[6]");
    expect(TYPE.meta.lineHeight + SPACE[6]).toBe(24);
    const metadata = chat.slice(
      chat.indexOf("{ago(message.createdAt)}"),
      chat.indexOf("</ScrollView>", chat.indexOf("{ago(message.createdAt)}")),
    );
    expect(metadata).toContain('variant="meta"');
    expect(metadata).not.toContain("fontSize: 9");
  });

  it("uses theme tokens for controls and the original send button colours", () => {
    for (const source of [chat, inbox])
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(inbox).toContain("borderColor: C.controlBorder");
    expect(chat).toContain("backgroundColor: C.action,");
    expect(chat).toContain("opacity: sendDisabled ? 0.5 : 1");
    expect(chat).toContain(
      '<Icon name="arrow-up" color={C.actionText} size={22} />',
    );
  });
});
