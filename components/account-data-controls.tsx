import {
  collectFullExport,
  type ExportFirstPage,
  type ExportSectionPage,
} from "@/lib/account-export";
import { useState } from "react";
import { Platform, Share, View } from "react-native";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { SPACE } from "../lib/ui-scales";

/** Hands the export to the person: a file download on the web, the share sheet on phones. */
async function deliverExport(json: string): Promise<void> {
  const name = `circles-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const url = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return;
  }
  await Share.share({ title: name, message: json });
}

/**
 * "Download my data" and "Delete my account". Available from your own profile and from the
 * age step, so people who cannot use the app yet can still exercise their data rights.
 */
export function AccountDataControls() {
  const { notify, logout } = useCircles();
  const exportData = trpc.account.exportData.useMutation();
  const deleteAccount = trpc.account.delete.useMutation();
  const utils = trpc.useUtils();
  const [message, setMessage] = useState<string | null>(null);

  async function download() {
    setMessage(null);
    try {
      const first = await exportData.mutateAsync(undefined);
      const data = await collectFullExport(
        first as ExportFirstPage,
        (input) =>
          utils.client.account.exportData.mutate(
            input,
          ) as Promise<ExportSectionPage>,
      );
      await deliverExport(JSON.stringify(data, null, 2));
      notify("Your data is ready.", "success");
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : "We couldn’t prepare your data. Try again.",
      );
    }
  }

  async function remove() {
    setMessage(null);
    const first = await confirmAction(
      "Delete your account?",
      "Your profile, posts, comments, messages, follows and photos will be permanently deleted. Circles you own go to another member, or are deleted if you are the only one in them.",
      "Continue",
    );
    if (!first) return;
    const second = await confirmAction(
      "This can’t be undone",
      "Download your data first if you want a copy. Delete your account now?",
      "Delete my account",
    );
    if (!second) return;
    try {
      await deleteAccount.mutateAsync({ confirm: "DELETE" });
      notify("Your account has been deleted.", "success");
      void Promise.resolve(logout()).catch(() => undefined);
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : "We couldn’t delete your account. Try again.",
      );
    }
  }

  return (
    <View style={{ gap: SPACE[8], marginTop: SPACE[12] }}>
      <T variant="bodyStrong">Your data</T>
      <T variant="meta" style={{ color: C.muted }}>
        Download a copy of what Circles holds about you, or delete your account.
      </T>
      <Button
        title="Download my data"
        icon="download-outline"
        secondary
        loading={exportData.isPending}
        onPress={() => void download()}
      />
      <Button
        title="Delete my account"
        icon="trash-outline"
        secondary
        loading={deleteAccount.isPending}
        onPress={() => void remove()}
      />
      {message ? (
        <T variant="meta" style={{ color: C.coral }}>
          {message}
        </T>
      ) : null}
    </View>
  );
}
