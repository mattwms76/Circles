import { offlineText } from "../lib/text-outbox-copy";
import { useLocale } from "../lib/i18n/use-locale";
import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, Heading, IconButton, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { useTextOutbox } from "../hooks/text-outbox-context";

export function QueueTextButton({
  onQueue,
  disabled = false,
}: {
  onQueue(): Promise<void>;
  disabled?: boolean;
}) {
  useLocale();
  const box = useTextOutbox();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!box) return null;
  return (
    <View style={{ gap: 8 }}>
      <Button
        title={offlineText("queue")}
        secondary
        disabled={disabled || pending || !box.ready}
        loading={pending}
        onPress={() => {
          setPending(true);
          setError(null);
          void onQueue()
            .catch(() => setError(offlineText("queueFailed")))
            .finally(() => setPending(false));
        }}
      />
      {box.error && (
        <>
          <StatusMessage message={box.error} tone="error" />
          <Button
            title={offlineText("retryStorage")}
            secondary
            onPress={box.retryStorage}
          />
        </>
      )}
      {error && <StatusMessage message={error} tone="error" />}
      <T style={{ color: C.muted, fontSize: 12 }}>{offlineText("textLimit")}</T>
    </View>
  );
}

export function TextOutboxList() {
  useLocale();
  const box = useTextOutbox();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!box) return null;
  const run = (action: () => Promise<void>) => {
    setError(null);
    void action().catch(() => setError(offlineText("changeFailed")));
  };
  return (
    <View style={{ gap: 14 }}>
      <StatusMessage
        message={box.busy ? offlineText("replaying") : offlineText("fifo")}
        tone="info"
      />
      {box.error && (
        <>
          <StatusMessage message={box.error} tone="error" />
          <Button
            title={offlineText("retryStorage")}
            secondary
            onPress={box.retryStorage}
          />
        </>
      )}
      {error && <StatusMessage message={error} tone="error" />}
      <Button
        title={offlineText("replay")}
        secondary
        disabled={box.busy || !box.ready}
        onPress={() => run(box.replay)}
      />
      {!box.items.length && (
        <T style={{ color: C.muted }}>{offlineText("empty")}</T>
      )}
      {box.items.map((item) => (
        <View
          key={item.operationId}
          style={{
            backgroundColor: C.bg,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.border,
            padding: 14,
            gap: 10,
          }}
        >
          <T variant="bodyStrong">
            {item.kind === "post"
              ? offlineText("post")
              : item.kind === "comment"
                ? offlineText("comment")
                : offlineText("message")}{" "}
            · {offlineText(item.status)}
          </T>
          <T>{item.text}</T>
          <T style={{ color: C.muted, fontSize: 12 }}>
            {item.kind === "post"
              ? item.circleId === null
                ? offlineText("publicAudience")
                : `${offlineText("circle")} ${item.circleId}`
              : item.kind === "comment"
                ? `${offlineText("postParent")} ${item.postId}`
                : `${offlineText("conversation")} ${item.conversationId}`}
          </T>
          <Button
            title={offlineText("retry")}
            secondary
            disabled={box.busy}
            onPress={() => run(() => box.retry(item.operationId))}
          />
          {confirm === item.operationId ? (
            <View style={{ gap: 8 }}>
              <StatusMessage
                message={offlineText("discardWarning")}
                tone="error"
              />
              <Button
                title={offlineText("discardConfirm")}
                disabled={box.busy}
                onPress={() =>
                  run(async () => {
                    await box.discard(item.operationId);
                    setConfirm(null);
                  })
                }
              />
              <Button
                title={offlineText("keep")}
                secondary
                onPress={() => setConfirm(null)}
              />
            </View>
          ) : (
            <Button
              title={offlineText("discard")}
              secondary
              disabled={box.busy}
              onPress={() => setConfirm(item.operationId)}
            />
          )}
        </View>
      ))}
      {box.durability && (
        <T style={{ color: C.muted, fontSize: 12 }}>
          {box.durability === "native-secure-store"
            ? offlineText("nativeStorage")
            : offlineText("browserStorage")}{" "}
          {offlineText("signoutClear")}
        </T>
      )}
    </View>
  );
}

export function TextOutboxLauncher() {
  useLocale();
  const box = useTextOutbox();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  if (!box || (!box.items.length && !box.error)) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${offlineText("open")}, ${box.items.length}`}
        onPress={() => setOpen(true)}
        style={{
          position: "absolute",
          right: 18,
          bottom: Math.max(82, insets.bottom + 70),
          backgroundColor: C.paper,
          borderColor: C.controlBorder,
          borderWidth: 1,
          borderRadius: 20,
          padding: 12,
        }}
      >
        <T style={{ color: C.ink }}>
          {offlineText("queuedText")} ({box.items.length})
        </T>
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
        accessibilityLabel={offlineText("queuedText")}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#19201B88",
            justifyContent: "flex-end",
            alignItems: "center",
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 570,
              maxHeight: "85%",
              backgroundColor: C.paper,
              borderTopLeftRadius: 25,
              borderTopRightRadius: 25,
              padding: 20,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                paddingBottom: 12,
              }}
            >
              <Heading>{offlineText("queuedText")}</Heading>
              <IconButton
                icon="close"
                label={offlineText("close")}
                onPress={() => setOpen(false)}
              />
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingBottom: Math.max(20, insets.bottom + 12),
              }}
            >
              <TextOutboxList />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
