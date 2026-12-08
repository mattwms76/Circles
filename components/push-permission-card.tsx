import { useCallback, useEffect, useState } from "react";
import { Linking, View } from "react-native";

import { Button, C, Heading, T, s } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { trpc } from "@/lib/trpc";

import {
  enablePushNotifications,
  getPushPermissionState,
  type PushPermissionState,
} from "../lib/push-registration";
import { SPACE } from "../lib/ui-scales";
import { t } from "../lib/i18n";

/**
 * Explains what phone notifications are for before the system prompt appears, and is the one
 * place a member can turn them on again after refusing. Hidden where push cannot work (web).
 */
export function PushPermissionCard({ viewerId }: { viewerId: number }) {
  const utils = trpc.useUtils();
  const [state, setState] = useState<PushPermissionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [registerFailed, setRegisterFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void getPushPermissionState().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, []);

  const turnOn = useCallback(async () => {
    setBusy(true);
    setRegisterFailed(false);
    try {
      const token = await enablePushNotifications(
        (input) => utils.client.push.register.mutate(input),
        viewerId,
      );
      const next = await getPushPermissionState();
      setState(next);
      setRegisterFailed(
        next !== "denied" && next !== "unsupported" && token === null,
      );
    } catch {
      setRegisterFailed(Boolean(1));
    } finally {
      setBusy(false);
    }
  }, [utils, viewerId]);

  if (!state || state === "unsupported") return null;

  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[10] }]}>
      <Heading level={2} variant="cardTitle">
        {t("activity.phoneNotifications")}
      </Heading>
      <T variant="body" style={{ color: C.secondary }}>
        {state === "granted"
          ? t("activity.phoneNotificationsOn")
          : state === "denied"
            ? t("activity.phoneNotificationsBlocked")
            : t("activity.phoneNotificationsExplain")}
      </T>
      {registerFailed ? (
        <StatusMessage
          tone="error"
          message={t("activity.phoneNotificationsCouldntTurnOn")}
        />
      ) : null}
      {state === "undetermined" ? (
        <Button
          title={t("activity.turnOnPhoneNotifications")}
          onPress={() => void turnOn()}
          loading={busy}
          disabled={busy}
        />
      ) : null}
      {registerFailed && state !== "undetermined" ? (
        <Button
          title={t("common.tryAgain")}
          onPress={() => void turnOn()}
          loading={busy}
          disabled={busy}
        />
      ) : null}
      {state === "denied" ? (
        <Button
          title={t("activity.openPhoneSettings")}
          secondary
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
    </View>
  );
}
