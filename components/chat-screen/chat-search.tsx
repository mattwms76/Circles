import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import {
  C,
  Empty,
  Icon,
  Input,
  Loading,
  T,
  ago as sentAgo,
} from "@/components/circles-ui";
import { trpc } from "@/lib/trpc";

import { useDebouncedValue } from "../../hooks/use-debounced-value";
import { t } from "../../lib/i18n";
import { SPACE } from "../../lib/ui-scales";

/**
 * Search inside one conversation. A quiet row above the thread opens a search box; while a word
 * is typed the matching messages replace the thread, otherwise `children` (the thread) show.
 */
export function ChatSearch({
  conversationId,
  children,
}: {
  conversationId: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const search = useDebouncedValue(term.trim());
  const active = open && search.length > 0;
  const results = trpc.social.searchMessages.useQuery(
    { conversationId, query: search, limit: 30 },
    { enabled: active },
  );
  const close = () => {
    setOpen(false);
    setTerm("");
  };

  return (
    <View style={{ flex: 1 }}>
      {open ? (
        <View
          style={{
            paddingHorizontal: SPACE[16],
            paddingVertical: SPACE[8],
            flexDirection: "row",
            alignItems: "flex-end",
            gap: SPACE[8],
          }}
        >
          <View style={{ flex: 1 }}>
            <Input
              value={term}
              onChangeText={setTerm}
              placeholder={t("chat.searchConversation")}
              label={t("chat.searchConversation")}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              maxLength={120}
            />
          </View>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t("chat.closeSearch")}
            style={{
              minHeight: 44,
              minWidth: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="close" color={C.muted} size={20} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("chat.searchConversation")}
          style={{
            alignSelf: "flex-end",
            minHeight: 44,
            minWidth: 44,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: SPACE[12],
          }}
        >
          <Icon name="search-outline" color={C.muted} size={20} />
        </Pressable>
      )}
      {active ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          {results.isLoading ? (
            <Loading />
          ) : results.isError ? (
            <Empty
              headingLevel={2}
              icon="search-outline"
              title={t("chat.searchFailed")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              actionLoading={results.isFetching}
              onAction={() => void results.refetch()}
            />
          ) : !results.data?.length ? (
            <Empty
              headingLevel={2}
              icon="search-outline"
              title={t("chat.noMessagesMatch")}
              text={t("chat.searchHint")}
            />
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{
                padding: SPACE[16],
                gap: SPACE[12],
              }}
              keyboardShouldPersistTaps="handled"
            >
              {results.data.map((message) => (
                <View
                  key={message.id}
                  style={{
                    gap: SPACE[4],
                    padding: SPACE[12],
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: C.border,
                    backgroundColor: C.paper,
                  }}
                >
                  <T variant="meta" style={{ color: C.muted }}>
                    {message.author.name} · {sentAgo(message.createdAt)}
                  </T>
                  <T variant="body" style={{ color: C.ink }}>
                    {message.text}
                  </T>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </View>
  );
}
