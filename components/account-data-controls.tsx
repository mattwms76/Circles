import { collectFullExport, type ExportFirstPage } from "@/lib/account-export";
import { useState } from "react";
import { Platform, Share, View } from "react-native";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, Input, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { confirmAction } from "@/components/safety-actions";
import { SPACE } from "../lib/ui-scales";
import { useAccountDataControlsData } from "../hooks/server/use-account-data-controls-data";
import { shareExportFile } from "../lib/export-file";
import { t } from "../lib/i18n";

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
    // Some browsers start the download after click() returns; revoking at once can cancel it.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return;
  }
  if (await shareExportFile(name, json)) return;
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
      notify(t("account.yourDataIsReady"), "success");
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : t("account.weCouldntPrepareYourDataTry"),
      );
    }
  }

  async function remove() {
    setMessage(null);
    const first = await confirmAction(
      t("account.deleteYourAccount"),
      t("account.yourProfilePostsCommentsMessagesFollows"),
      t("account.continue"),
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
      notify(t("account.yourAccountHasBeenDeleted"), "success");
      void Promise.resolve(logout()).catch(() => undefined);
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : t("account.weCouldntDeleteYourAccountTry"),
      );
    }
  }

  return (
    <View style={{ gap: SPACE[8], marginTop: SPACE[12] }}>
      <T variant="bodyStrong">{t("account.yourData")}</T>
      <T variant="meta" style={{ color: C.muted }}>
        {t("account.downloadACopyOfWhatCircles")}
      </T>
      <Button
        title={t("account.downloadMyData")}
        icon="download-outline"
        secondary
        loading={exportData.isPending}
        onPress={() => void download()}
      />
      <Button
        title={t("account.deleteMyAccount")}
        icon="trash-outline"
        secondary
        loading={deleteAccount.isPending}
        onPress={() => void remove()}
      />
      {confirmingDeletion ? (
        <View style={{ gap: SPACE[8] }}>
          <Input
            label={t("account.confirmToDelete")}
            placeholder={t("account.yourPasswordOrYourAccountEmail")}
            secureTextEntry
            value={proof}
            onChangeText={setProof}
            accessibilityLabel={t("account.confirmToDelete")}
          />
          <Button
            title={t("account.deleteMyAccountNow")}
            accessibilityLabel={t("account.deleteMyAccountNow")}
            loading={deleteAccount.isPending}
            disabled={proof.trim().length < 3}
            onPress={() => void confirmDeletion()}
          />
          <Button
            title={t("common.cancel")}
            secondary
            onPress={() => {
              setConfirmingDeletion(false);
              setProof("");
            }}
          />
        </View>
      ) : null}
      {message ? <StatusMessage tone="error" message={message} /> : null}
    </View>
  );
}
