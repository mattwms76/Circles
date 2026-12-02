import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { createTRPCClient } from "@/lib/trpc";

import { StatusMessage } from "./status-message";
import { C } from "../lib/circles-theme";
import { SPACE, TYPE } from "../lib/ui-scales";

import type { LiveMediaProps } from "./live-media-shared";
import { t } from "../lib/i18n";

/** Graceful fallback for an unsupported platform; web and native use platform files. */
export default function LiveMedia({
  streamId,
  host,
  onError,
  errorRecoveryInRoute = false,
  onMediaPhaseChange,
}: LiveMediaProps) {
  const message = t("live.liveVideoIsNotSupportedOn");
  const callbackRef = useRef({ onError, onMediaPhaseChange });
  const [client] = useState(createTRPCClient);

  useEffect(() => {
    callbackRef.current = { onError, onMediaPhaseChange };
  }, [onError, onMediaPhaseChange]);

  useEffect(() => {
    callbackRef.current.onMediaPhaseChange?.({
      phase: "joining",
      generation: null,
    });
    callbackRef.current.onMediaPhaseChange?.({
      phase: "error",
      generation: null,
      message,
    });
    callbackRef.current.onError?.(message);
    if (host) {
      // Even this fallback may only end the host lifecycle that it just joined;
      // it never treats an omitted generation as current authority.
      void client.live.join
        .mutate({ streamId })
        .then(({ generation }) =>
          client.live.end.mutate({ streamId, generation }),
        )
        .catch(() => undefined);
    }
    // Callback identities intentionally do not restart this lifecycle; the
    // message is a stable string for the mounted locale.
  }, [client, host, message, streamId]);

  return (
    <View style={styles.frame}>
      <View style={styles.statusBackplate}>
        <StatusMessage
          message={
            errorRecoveryInRoute ? t("common.videoUnavailable") : message
          }
          tone="error"
          announce={!errorRecoveryInRoute}
          style={styles.message}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: 16 / 9,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACE[16],
    borderRadius: 12,
    backgroundColor: "#161616", // Fixed video black is independent of the app theme.
  },
  statusBackplate: {
    backgroundColor: C.paper,
    borderRadius: 12,
    paddingHorizontal: SPACE[14],
    paddingVertical: SPACE[10],
  },
  message: { ...TYPE.label, textAlign: "center" },
});
