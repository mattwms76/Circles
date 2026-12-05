import { featureText as pf } from "../lib/profile-feature-copy";
import { collectFullExport, type ExportFirstPage } from "@/lib/account-export";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, Input, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { StatusMessage } from "./status-message";
import { GoogleAuthControl } from "./google-auth-control";
import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import { readGoogleDeletionProof } from "../lib/google-auth-client";
import { deliverAccountData } from "../lib/account-data-delivery";
import { useAccountDeletionContinuation } from "./account-deletion-continuation";
import { trpc } from "../lib/trpc";
import { SPACE } from "../lib/ui-scales";
import { useAccountDataControlsData } from "../hooks/server/use-account-data-controls-data";
import { t } from "../lib/i18n";

export { deliverAccountData } from "../lib/account-data-delivery";
export function AccountDataControls() {
  const { user, authState } = useCircles();
  if (!user || authState !== "authenticated") return null;
  return (
    <AccountDataControlsInstance key={`data:${user.id}`} actorId={user.id} />
  );
}
function AccountDataControlsInstance({ actorId }: { actorId: number }) {
  const { notify, user } = useCircles();
  const continueDeletion = useAccountDeletionContinuation();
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
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [proof, setProof] = useState("");
  const [signInEmail, setSignInEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const flight = useRef(false);
  const locked = pending || googlePending || continueDeletion?.locked === true;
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
    try {
      const googleDeletionProof = await readGoogleDeletionProof({
        getActor: () => actor.current,
        isMounted: () => boundary.isCurrent(operation),
      });
      if (!boundary.isCurrent(operation)) return;
      if (!continueDeletion)
        throw new Error("Deletion continuation unavailable.");
      await continueDeletion.run(
        { actorId, credentialGeneration: operation.credentialGeneration },
        () =>
          deleteAccount.mutateAsync({
            confirm: "DELETE",
            viewerScope: actorId,
            ...(proof ? { password: proof, confirmEmail: proof } : {}),
            ...(signInEmail.trim() ? { signInEmail: signInEmail.trim() } : {}),
            ...(googleDeletionProof ? { googleDeletionProof } : {}),
          }),
      );
    } catch (error) {
      if (boundary.isCurrent(operation))
        setMessage(
          error instanceof Error && error.message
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
      <StatusMessage message={message} tone="error" />
    </View>
  );
}
