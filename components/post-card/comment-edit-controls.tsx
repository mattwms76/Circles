import { useState } from "react";
import { View } from "react-native";

import { errorReasonMessage } from "../../lib/error-reason";
import { t } from "../../lib/i18n";
import { trpc } from "../../lib/trpc";
import { SPACE } from "../../lib/ui-scales";
import { Button, Input } from "../circles-ui";
import { StatusMessage } from "../status-message";

/** Author-only inline editor for one comment. The server refuses edits while it is reported. */
export function CommentEditControls({
  commentId,
  initialText,
  onSaved,
}: {
  commentId: number;
  initialText: string;
  onSaved: () => void;
}) {
  const edit = trpc.social.editComment.useMutation();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <Button
        title={t("feed.editComment")}
        icon="create-outline"
        secondary
        onPress={() => {
          setText(initialText);
          setError(null);
          setEditing(true);
        }}
      />
    );
  }

  return (
    <View style={{ gap: SPACE[8], width: "100%" }}>
      <Input
        label={t("feed.editYourComment")}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={10_000}
      />
      <StatusMessage message={error} tone="error" />
      <View style={{ flexDirection: "row", gap: SPACE[8], flexWrap: "wrap" }}>
        <Button
          title={t("feed.saveComment")}
          loading={edit.isPending}
          disabled={!text.trim()}
          onPress={() => {
            setError(null);
            edit.mutate(
              { commentId, text },
              {
                onSuccess: () => {
                  setEditing(false);
                  onSaved();
                },
                onError: (caught) =>
                  setError(
                    errorReasonMessage(caught, t("feed.couldntSaveComment")),
                  ),
              },
            );
          }}
        />
        <Button
          title={t("common.cancel")}
          secondary
          disabled={edit.isPending}
          onPress={() => setEditing(false)}
        />
      </View>
    </View>
  );
}
