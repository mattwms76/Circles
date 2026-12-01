import { collectFullExport, type ExportFirstPage } from "@/lib/account-export";
import { useState } from "react";
import { Platform, Share, View } from "react-native";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, Input, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { SPACE } from "../lib/ui-scales";
import { useAccountDataControlsData } from "../hooks/server/use-account-data-controls-data";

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
  const { exportData, deleteAccount, fetchExportSection } =
    useAccountDataControlsData();
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [proof, setProof] = useState("");

  async function download() {
    setMessage(null);
    try {
      const first = await exportData.mutateAsync(undefined);
      const data = await collectFullExport(
        first as ExportFirstPage,
        fetchExportSection,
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
    // A destructive action needs a real second factor, not a constant anyone can type.
    // The server decides whether this is checked as a password or as the account email.
    setConfirmingDeletion(true);
  }

  async function confirmDeletion() {
    setMessage(null);
    try {
      await deleteAccount.mutateAsync({
        confirm: "DELETE",
        password: proof,
        confirmEmail: proof,
      });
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
      {confirmingDeletion ? (
        <View style={{ gap: SPACE[8] }}>
          <Input
            label="Confirm to delete"
            placeholder="Your password, or your account email"
            secureTextEntry
            value={proof}
            onChangeText={setProof}
            accessibilityLabel="Confirm to delete"
          />
          <Button
            title="Delete my account now"
            accessibilityLabel="Delete my account now"
            loading={deleteAccount.isPending}
            disabled={proof.trim().length < 3}
            onPress={() => void confirmDeletion()}
          />
          <Button
            title="Cancel"
            secondary
            onPress={() => {
              setConfirmingDeletion(false);
              setProof("");
            }}
          />
        </View>
      ) : null}
      {message ? (
        <T variant="meta" style={{ color: C.coral }}>
          {message}
        </T>
      ) : null}
    </View>
  );
}
