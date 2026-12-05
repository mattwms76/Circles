import { featureText as pf } from "../lib/profile-feature-copy";
import { collectFullExport, type ExportFirstPage } from "@/lib/account-export";
import { useRef, useState } from "react";
import { Platform, Share, View } from "react-native";
import { useRouter } from "expo-router";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, Input, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { StatusMessage } from "./status-message";
import { GoogleAuthControl } from "./google-auth-control";
import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import { readGoogleDeletionProof } from "../lib/google-auth-client";
import type { ProviderErasureReceipt } from "../shared/auth-lifecycle";
import { captureErasureReceipt } from "../lib/erasure-receipt-handoff";
import { trpc } from "../lib/trpc";
import { SPACE } from "../lib/ui-scales";
import { useAccountDataControlsData } from "../hooks/server/use-account-data-controls-data";
import { t } from "../lib/i18n";

/** Never invoke delivery until the initiating actor, credential and mount still match. */
export async function deliverAccountData(
  json: string,
  name: string,
): Promise<void> {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const url = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }
  await Share.share({ title: name, message: json });
}
export function AccountDataControls() {
  const { user, authState } = useCircles();
  if (!user || authState !== "authenticated") return null;
  return (
    <AccountDataControlsInstance key={`data:${user.id}`} actorId={user.id} />
  );
}
function AccountDataControlsInstance({ actorId }: { actorId: number }) {
  const { notify, logout, user } = useCircles();
  const router = useRouter();
  const boundary = useScopedUiOperation(
    user?.id ?? null,
    `account-data:${actorId}`,
  );
  const actor = useRef(user?.id ?? null);
  const { exportData, deleteAccount, fetchExportSection } =
    useAccountDataControlsData();
  const google = trpc.account.googleSecurity.useQuery(undefined, {
    queryKeyHashFn: (key) => JSON.stringify(["data-google", actorId, key]),
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
  });
  const [committedReceipt, setCommittedReceipt] =
    useState<ProviderErasureReceipt | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [proof, setProof] = useState("");
  const [signInEmail, setSignInEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const flight = useRef(false);
  const locked = pending || googlePending || committedReceipt !== null;
  async function download() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    const assertCurrent = () => {
      if (!boundary.isCurrent(operation))
        throw new Error("Export account changed.");
    };
    try {
      const first = await exportData.mutateAsync({ viewerScope: actorId });
      assertCurrent();
      const data = await collectFullExport(
        first as ExportFirstPage,
        (input) => {
          assertCurrent();
          return fetchExportSection({ ...input, viewerScope: actorId });
        },
        { actorId, assertCurrent },
      );
      assertCurrent();
      await deliverAccountData(
        JSON.stringify(data, null, 2),
        `circles-my-data-${new Date().toISOString().slice(0, 10)}.json`,
      );
      if (boundary.isCurrent(operation))
        notify(t("account.yourDataIsReady"), "success");
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(t("account.weCouldntPrepareYourDataTry"));
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  async function remove() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    const first = await confirmAction(
      t("account.deleteYourAccount"),
      t("account.yourProfilePostsCommentsMessagesFollows"),
      t("account.continue"),
    );
    if (first && boundary.isCurrent(operation)) {
      setMessage(null);
      setConfirmingDeletion(true);
    }
  }
  async function confirmDeletion() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    let locallyDeleted = false;
    try {
      const googleDeletionProof = await readGoogleDeletionProof({
        getActor: () => actor.current,
        isMounted: () => boundary.isCurrent(operation),
      });
      if (!boundary.isCurrent(operation)) return;
      const result = await deleteAccount.mutateAsync({
        confirm: "DELETE",
        viewerScope: actorId,
        ...(proof ? { password: proof, confirmEmail: proof } : {}),
        ...(signInEmail.trim() ? { signInEmail: signInEmail.trim() } : {}),
        ...(googleDeletionProof ? { googleDeletionProof } : {}),
      });
      if (!boundary.isCurrent(operation)) return;
      locallyDeleted = true;
      setCommittedReceipt(result.erasureReceipt);
      // Capture the minimal capability BEFORE logout clears actor-owned auth storage.
      try {
        await captureErasureReceipt(
          result.erasureReceipt,
          actorId,
          operation.credentialGeneration,
          () => boundary.isCurrent(operation),
        );
      } catch {
        if (!boundary.isCurrent(operation)) return;
        // Explicit delivery is the fallback, not secret logging or a false complete-erasure claim.
        await deliverAccountData(
          JSON.stringify(result.erasureReceipt),
          "circles-erasure-receipt.json",
        );
      }
      if (!boundary.isCurrent(operation)) return;
      setProof("");
      setSignInEmail("");
      // No await between the last actor check and initiating logout. This route
      // survives the guest remount and owns only public receipt progress.
      router.replace("/account/erasure");
      await logout();
    } catch (error) {
      if (boundary.isCurrent(operation))
        setMessage(
          locallyDeleted
            ? pf(
                "Local account deletion completed, but receipt delivery or sign-out could not be confirmed. Save the private receipt below and finish secure sign-out; upstream erasure may remain pending.",
              )
            : error instanceof Error && error.message
              ? error.message
              : t("account.weCouldntDeleteYourAccountTry"),
        );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  const googleLinked =
    google.isFetchedAfterMount &&
    !google.isFetching &&
    !google.isError &&
    google.data?.linked === true;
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
        loading={pending}
        disabled={locked}
        onPress={() => void download()}
      />
      <Button
        title={t("account.deleteMyAccount")}
        icon="trash-outline"
        secondary
        loading={pending}
        disabled={locked}
        onPress={() => void remove()}
      />
      {confirmingDeletion && (
        <View style={{ gap: SPACE[8] }}>
          <T variant="meta">
            {pf(
              "Open safety review or retained circle evidence can block deletion. A blocked result leaves the account in place. Upstream erasure may remain pending or unavailable after local deletion.",
            )}
          </T>
          {googleLinked && (
            <GoogleAuthControl
              purpose="delete"
              disabled={pending}
              onPendingChange={setGooglePending}
            />
          )}
          <Input
            label={t("account.confirmToDelete")}
            placeholder={t("account.yourPasswordOrYourAccountEmail")}
            secureTextEntry
            value={proof}
            editable={!locked}
            onChangeText={setProof}
            accessibilityLabel={t("account.confirmToDelete")}
          />
          <Input
            label={pf(
              "Email sign-in address (if different from your account email)",
            )}
            value={signInEmail}
            editable={!locked}
            onChangeText={setSignInEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            maxLength={320}
          />
          <Button
            title={t("account.deleteMyAccountNow")}
            accessibilityLabel={t("account.deleteMyAccountNow")}
            loading={pending}
            disabled={locked || (!googleLinked && proof.trim().length < 3)}
            onPress={() => void confirmDeletion()}
          />
          <Button
            title={t("common.cancel")}
            secondary
            disabled={locked}
            onPress={() => {
              setConfirmingDeletion(false);
              setProof("");
              setSignInEmail("");
            }}
          />
        </View>
      )}
      {committedReceipt && (
        <View style={{ gap: 8 }}>
          <StatusMessage
            tone="info"
            message={pf(
              "Local account deletion completed. Keep this private receipt to check upstream erasure; it is not a sign-in credential.",
            )}
          />
          <T selectable>{committedReceipt.receipt}</T>
          <Button
            title={pf("Save private erasure receipt")}
            secondary
            disabled={pending}
            onPress={() => {
              const operation = boundary.capture();
              if (operation && boundary.isCurrent(operation))
                void deliverAccountData(
                  JSON.stringify(committedReceipt, null, 2),
                  "circles-erasure-receipt.json",
                ).catch(() => {
                  if (boundary.isCurrent(operation))
                    setMessage(
                      "The receipt could not be delivered. Keep it private and try again.",
                    );
                });
            }}
          />
          <Button
            title={pf("Finish secure sign-out")}
            secondary
            disabled={pending}
            onPress={() => {
              const operation = boundary.capture();
              if (!operation || !boundary.isCurrent(operation)) return;
              router.replace("/account/erasure");
              void logout().catch(() => undefined);
            }}
          />
        </View>
      )}
      <StatusMessage message={message} tone="error" />
    </View>
  );
}
