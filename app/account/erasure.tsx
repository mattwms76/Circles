import { featureText as pf } from "../../lib/profile-feature-copy";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { AppShell } from "../../components/app-shell";
import { Button, C, Heading, Input, T } from "../../components/circles-ui";
import { StatusMessage } from "../../components/status-message";
import { deliverAccountData } from "../../components/account-data-controls";
import { useCircles } from "../../hooks/circles-context";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import { credentialAdmission } from "../../lib/credential-admission";
import { receiveErasureReceipt } from "../../lib/erasure-receipt-handoff";
import { trpc } from "../../lib/trpc";
import {
  AUTH_CAPABILITY_PATTERN,
  type ProviderErasureReceipt,
} from "../../shared/auth-lifecycle";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function ErasureScreen() {
  useLocale();
  const { user, authState } = useCircles();
  const admission = useSyncExternalStore(
    credentialAdmission.subscribe,
    () => {
      const value = credentialAdmission.getSnapshot();
      return value.admitted && value.hydrated ? value.generation : -1;
    },
    () => -1,
  );
  if (user || authState !== "guest" || admission < 0)
    return (
      <AppShell sidebar={false}>
        <StatusMessage
          tone="info"
          message={pf(
            "Finishing secure sign-out. Erasure receipts are never shown to a signed-in replacement account.",
          )}
        />
      </AppShell>
    );
  return (
    <ErasureGuest key={`erasure-guest:${admission}`} generation={admission} />
  );
}
function ErasureGuest({ generation }: { generation: number }) {
  const utils = trpc.useUtils();
  const boundary = useScopedUiOperation(null, "erasure-receipt");
  const [receipt, setReceipt] = useState<ProviderErasureReceipt | null>(null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flight = useRef(false);
  useEffect(() => {
    let mounted = true;
    void receiveErasureReceipt(
      null,
      generation,
      () => mounted && credentialAdmission.isGenerationAdmitted(generation),
    ).then(
      (value) => {
        if (mounted && value) {
          setReceipt(value);
          setInput(value.receipt);
        }
      },
      () => {
        if (mounted)
          setError(
            pf(
              "The receipt handoff could not be read. Use your saved receipt to check progress.",
            ),
          );
      },
    );
    return () => {
      mounted = false;
    };
  }, [generation]);
  async function check(retry: boolean) {
    const value = input.trim();
    if (pending || flight.current || !AUTH_CAPABILITY_PATTERN.test(value))
      return;
    const operation = boundary.capture();
    if (!operation) return;
    flight.current = true;
    setPending(true);
    setError(null);
    try {
      const progress = retry
        ? await utils.client.account.retryErasure.mutate({ receipt: value })
        : await utils.client.account.erasureStatus.mutate({ receipt: value });
      if (boundary.isCurrent(operation))
        setReceipt({ ...progress, receipt: value });
    } catch {
      if (boundary.isCurrent(operation))
        setError(
          pf(
            "Erasure progress could not be checked. Keep this receipt and try again later.",
          ),
        );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  async function save() {
    const operation = boundary.capture();
    if (!operation || !receipt) return;
    try {
      if (boundary.isCurrent(operation))
        await deliverAccountData(
          JSON.stringify(receipt, null, 2),
          "circles-erasure-receipt.json",
        );
    } catch {
      if (boundary.isCurrent(operation))
        setError(
          pf(
            "The receipt could not be delivered. Keep this screen open and try saving it again.",
          ),
        );
    }
  }
  return (
    <AppShell title={pf("Erasure receipt")} sidebar={false}>
      <View style={{ gap: 16 }}>
        <Heading variant="title">{pf("Your deletion receipt")}</Heading>
        <T style={{ color: C.secondary }}>
          {pf(
            "This capability reveals erasure progress only, never profile or account data. Keep it private. It is not a Circles sign-in credential.",
          )}
        </T>
        <Input
          label={pf("Erasure receipt")}
          value={input}
          editable={!pending}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={43}
          secureTextEntry
        />
        <Button
          title={pf("Check erasure progress")}
          loading={pending}
          disabled={pending || !AUTH_CAPABILITY_PATTERN.test(input.trim())}
          onPress={() => void check(false)}
        />
        {receipt && (
          <>
            <StatusMessage
              tone="success"
              message={pf("Local account deletion completed.")}
            />
            <StatusMessage
              tone={receipt.upstream === "complete" ? "success" : "info"}
              message={
                receipt.upstream === "complete"
                  ? pf("Supported upstream credential erasure is complete.")
                  : receipt.upstream === "pending"
                    ? pf(
                        "Upstream credential erasure is pending. Keep this receipt to check or retry.",
                      )
                    : pf(
                        "Upstream account erasure is unavailable. Local deletion does not delete a Google account or imply that every provider erased its records.",
                      )
              }
            />
            <Button
              title={pf("Save erasure receipt")}
              secondary
              disabled={pending}
              onPress={() => void save()}
            />
            {receipt.retryAvailable && (
              <Button
                title={pf("Retry upstream erasure")}
                secondary
                disabled={pending}
                loading={pending}
                onPress={() => void check(true)}
              />
            )}
            {receipt.retryAfterSeconds !== null && (
              <T variant="meta">
                {pf("Retry guidance:")} {receipt.retryAfterSeconds}{" "}
                {pf("seconds.")}
              </T>
            )}
          </>
        )}
        <StatusMessage tone="error" message={error} />
        <Button
          title={t("common.cancel")}
          secondary
          disabled={pending}
          onPress={() => {
            setReceipt(null);
            setInput("");
            setError(null);
          }}
        />
      </View>
    </AppShell>
  );
}
