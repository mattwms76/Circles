import { d1Copy } from "../../lib/design-d1-copy";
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
        <StatusMessage tone="info" message={d1Copy("erasureWait")} />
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
        if (mounted) setError(d1Copy("erasureReadError"));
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
      if (boundary.isCurrent(operation)) setError(d1Copy("erasureCheckError"));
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
      if (boundary.isCurrent(operation)) setError(d1Copy("receiptSaveError"));
    }
  }
  return (
    <AppShell title={d1Copy("receiptTitle")} sidebar={false}>
      <View style={{ gap: 16 }}>
        <Heading variant="title">{d1Copy("receiptHeading")}</Heading>
        <T style={{ color: C.secondary }}>{d1Copy("receiptHelper")}</T>
        <Input
          label={d1Copy("receiptTitle")}
          value={input}
          editable={!pending}
          onChangeText={setInput}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={43}
          secureTextEntry
        />
        <Button
          title={d1Copy("checkErasure")}
          loading={pending}
          disabled={pending || !AUTH_CAPABILITY_PATTERN.test(input.trim())}
          onPress={() => void check(false)}
        />
        {receipt && (
          <>
            <StatusMessage tone="success" message={d1Copy("localDeleted")} />
            <StatusMessage
              tone={receipt.upstream === "complete" ? "success" : "info"}
              message={
                receipt.upstream === "complete"
                  ? d1Copy("erasureComplete")
                  : receipt.upstream === "pending"
                    ? d1Copy("erasurePending")
                    : d1Copy("erasureUnavailable")
              }
            />
            <Button
              title={d1Copy("saveReceipt")}
              secondary
              disabled={pending}
              onPress={() => void save()}
            />
            {receipt.retryAvailable && (
              <Button
                title={d1Copy("retryErasure")}
                secondary
                disabled={pending}
                loading={pending}
                onPress={() => void check(true)}
              />
            )}
            {receipt.retryAfterSeconds !== null && (
              <T variant="meta">
                {d1Copy("retrySeconds", { seconds: receipt.retryAfterSeconds })}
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
