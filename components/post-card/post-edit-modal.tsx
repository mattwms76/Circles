import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, View } from "react-native";

import { errorReasonMessage } from "../../lib/error-reason";
import { t } from "../../lib/i18n";
import { invalidatePostFeeds } from "../../lib/source-query-invalidation";
import { trpc } from "../../lib/trpc";
import type { Post } from "../../shared/social";
import { Button, C, Heading, Input } from "../circles-ui";
import { ScrimFill } from "../scrim-fill";
import { StatusMessage } from "../status-message";

/** Author-only caption editor. The server refuses edits while the moment is under review. */
export function PostEditModal({
  post,
  insets,
  onClose,
  notify,
}: {
  post: Post;
  insets: { top: number; bottom: number };
  onClose: () => void;
  notify: (message: string, tone?: "info" | "success" | "error") => void;
}) {
  const utils = trpc.useUtils();
  const edit = trpc.social.editPost.useMutation();
  const [text, setText] = useState(post.text);
  const [alt, setAlt] = useState(post.mediaAlt ?? "");
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    edit.mutate(
      { postId: post.id, text, ...(post.media ? { mediaAlt: alt } : {}) },
      {
        onSuccess: () => {
          void invalidatePostFeeds(utils);
          notify(t("feed.captionUpdated"), "success");
          onClose();
        },
        onError: (caught) =>
          setError(errorReasonMessage(caught, t("feed.couldntSaveCaption"))),
      },
    );
  }

  return (
    <Modal
      accessibilityLabel={t("feed.editYourCaption")}
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: 30,
            paddingTop: Math.max(30, insets.top + 16),
            paddingBottom: Math.max(30, insets.bottom + 16),
          }}
        >
          <ScrimFill />
          <View
            style={{
              width: "100%",
              maxWidth: 380,
              backgroundColor: C.paper,
              borderRadius: 20,
              padding: 22,
              gap: 12,
            }}
          >
            <Heading style={{ fontSize: 18, fontWeight: "700" }}>
              {t("feed.editYourCaption")}
            </Heading>
            <Input
              label={t("feed.editYourCaption")}
              value={text}
              onChangeText={setText}
              multiline
              maxLength={10_000}
            />
            {post.media ? (
              <Input
                label={t("feed.describeYourMedia")}
                placeholder={t("feed.describeYourMediaHint")}
                value={alt}
                onChangeText={setAlt}
                multiline
                maxLength={1_000}
              />
            ) : null}
            <StatusMessage message={error} tone="error" />
            <Button
              title={t("feed.saveCaption")}
              loading={edit.isPending}
              onPress={save}
            />
            <Button
              title={t("common.cancel")}
              secondary
              disabled={edit.isPending}
              onPress={onClose}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
