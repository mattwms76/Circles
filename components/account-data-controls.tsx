import { d1Copy } from "../lib/design-d1-copy";
import { d6Copy, localizeD6Status } from "../lib/design-d6-copy";
import { collectFullExport, type ExportFirstPage } from "@/lib/account-export";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, Input, T } from "@/components/circles-ui";
import { confirmAction } from "@/components/safety-actions";
import { StatusMessage } from "./status-message";
import { GoogleAuthControl } from "./google-auth-control";
import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import {
  readGoogleDeletionProof,
  cancelAndDrainGoogleAuth,
} from "../lib/google-auth-client";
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
  const security = trpc.auth.security.useQuery(undefined, {
    queryKeyHashFn: (key) => JSON.stringify(["data-security", actorId, key]),
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
  });
  const googleFresh =
    google.isFetchedAfterMount && !google.isFetching && !google.isError;
  const securityFresh =
    security.isFetchedAfterMount && !security.isFetching && !security.isError;
  const googleLinked = googleFresh && google.data?.linked === true;
  // A disabled/unavailable email integration can conceal an unsuccessful optional identity
  // lookup in the legacy security DTO. It is NOT proof of an unlinked password identity.
  const method = googleLinked
    ? "google"
    : googleFresh &&
        google.data?.linked === false &&
        securityFresh &&
        security.data?.emailAuthAvailable
      ? security.data.emailSignInLinked
        ? "password"
        : security.data.accountEmail?.trim()
          ? "email"
          : "unavailable"
      : "unavailable";
  const methodRef = useRef(method);
  useLayoutEffect(() => {
    methodRef.current = method;
    actor.current = user?.id ?? null;
  }, [method, user?.id]);
  const [googleProofReady, setGoogleProofReady] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [proof, setProof] = useState("");
  const [emailProof, setEmailProof] = useState("");
  const [signInEmail, setSignInEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const flight = useRef(false);
  const locked = pending || googlePending || continueDeletion?.locked === true;
  const googleReady = googleLinked && google.data?.availability.ready === true;
  useEffect(() => {
    const operation = boundary.capture();
    if (!operation || !confirmingDeletion || !googleReady) return;
    let active = true;
    void readGoogleDeletionProof({
      getActor: () => actor.current,
      isMounted: () => active && boundary.isCurrent(operation),
    }).then(
      (value) => {
        if (active && boundary.isCurrent(operation))
          setGoogleProofReady(!!value);
      },
      () => {
        if (active && boundary.isCurrent(operation)) setGoogleProofReady(false);
      },
    );
    return () => {
      active = false;
    };
  }, [boundary, confirmingDeletion, googleReady, googlePending]);
  const proofReady =
    method === "password"
      ? proof.length > 0
      : method === "email"
        ? emailProof.trim().length > 0
        : method === "google" && googleReady && googleProofReady;
  async function refreshProof() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    try {
      await Promise.all([google.refetch(), security.refetch()]);
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(d6Copy("methodUnavailable"));
    }
  }
  async function cancelDeletion() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    setProof("");
    setEmailProof("");
    setSignInEmail("");
    setGoogleProofReady(false);
    flight.current = true;
    setPending(true);
    try {
      // Reuse the existing owned durable cancellation; no new proof store/coordinator.
      await cancelAndDrainGoogleAuth();
      if (boundary.isCurrent(operation)) {
        setConfirmingDeletion(false);
        setMessage(null);
      }
    } catch {
      if (boundary.isCurrent(operation)) setMessage(d6Copy("cancelProofError"));
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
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
    if (locked || flight.current || !proofReady || method === "unavailable")
      return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== actorId) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    try {
      const googleDeletionProof =
        method === "google"
          ? await readGoogleDeletionProof({
              getActor: () => actor.current,
              isMounted: () => boundary.isCurrent(operation),
            })
          : null;
      if (!boundary.isCurrent(operation) || methodRef.current !== method)
        return;
      if (method === "google" && !googleDeletionProof) {
        setGoogleProofReady(false);
        setMessage(d6Copy("googleProofMissing"));
        return;
      }
      if (!continueDeletion)
        throw new Error("Deletion continuation unavailable.");
      await continueDeletion.run(
        { actorId, credentialGeneration: operation.credentialGeneration },
        () =>
          deleteAccount.mutateAsync({
            confirm: "DELETE",
            viewerScope: actorId,
            ...(method === "password" ? { password: proof } : {}),
            ...(method === "email" ? { confirmEmail: emailProof } : {}),
            ...(method === "password" && signInEmail.trim()
              ? { signInEmail: signInEmail.trim() }
              : {}),
            ...(googleDeletionProof ? { googleDeletionProof } : {}),
          }),
      );
      if (boundary.isCurrent(operation)) {
        setProof("");
        setEmailProof("");
        setSignInEmail("");
        setGoogleProofReady(false);
      }
    } catch {
      if (boundary.isCurrent(operation)) setMessage(d1Copy("deleteError"));
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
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
          <T variant="meta">{d1Copy("deleteReview")}</T>
          {method === "google" ? (
            <>
              <T variant="body" style={{ color: C.secondary }}>
                {d6Copy("googleHelper")}
              </T>
              <GoogleAuthControl
                purpose="delete"
                disabled={pending}
                onPendingChange={setGooglePending}
              />
              {!googleProofReady && (
                <T variant="meta">{d6Copy("googleProofMissing")}</T>
              )}
            </>
          ) : method === "password" ? (
            <>
              <Input
                label={d6Copy("passwordLabel")}
                accessibilityLabel={d6Copy("passwordLabel")}
                accessibilityHint={d6Copy("passwordHelper")}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                autoCapitalize="none"
                autoCorrect={false}
                value={proof}
                editable={!locked}
                onChangeText={setProof}
              />
              <T variant="body" style={{ color: C.secondary }}>
                {d6Copy("passwordHelper")}
              </T>
              <Input
                label={d6Copy("signInEmailLabel")}
                value={signInEmail}
                editable={!locked}
                onChangeText={setSignInEmail}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                keyboardType="email-address"
                maxLength={320}
              />
            </>
          ) : method === "email" ? (
            <>
              <Input
                label={d6Copy("emailLabel")}
                accessibilityLabel={d6Copy("emailLabel")}
                accessibilityHint={d6Copy("emailHelper")}
                secureTextEntry={false}
                value={emailProof}
                editable={!locked}
                onChangeText={setEmailProof}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                maxLength={320}
              />
              <T variant="body" style={{ color: C.secondary }}>
                {d6Copy("emailHelper")}
              </T>
            </>
          ) : null}
          {method === "unavailable" || (method === "google" && !googleReady) ? (
            <StatusMessage tone="error" message={d6Copy("methodUnavailable")} />
          ) : null}
          <Button
            title={d6Copy("refreshProof")}
            secondary
            disabled={locked || google.isFetching || security.isFetching}
            loading={google.isFetching || security.isFetching}
            onPress={() => void refreshProof()}
          />
          <Button
            title={t("account.deleteMyAccountNow")}
            accessibilityLabel={t("account.deleteMyAccountNow")}
            loading={pending}
            disabled={locked || !proofReady}
            onPress={() => void confirmDeletion()}
          />
          <Button
            title={t("common.cancel")}
            secondary
            disabled={locked}
            onPress={() => void cancelDeletion()}
          />
        </View>
      )}
      <StatusMessage message={localizeD6Status(message)} tone="error" />
    </View>
  );
}
