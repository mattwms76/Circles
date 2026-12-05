import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform } from "react-native";
import type { EmailAuthRequestOptions } from "../lib/email-auth-client";
import {
  EMAIL_AUTH_FAILURE_MESSAGES,
  isEmailAuthFailureCode,
  createEmailLinkMemoryStore,
  emailResendSecondsRemaining,
} from "../lib/email-auth-recovery";
import { t, localizeFixedMessage } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";

export function useEmailResendCooldown(
  initialRequestedAt: number | null = null,
) {
  const [lastRequestedAt, setLastRequestedAt] = useState(initialRequestedAt);
  const [now, setNow] = useState(() => Date.now());
  const secondsRemaining = emailResendSecondsRemaining(lastRequestedAt, now);
  useEffect(() => {
    if (lastRequestedAt === null || secondsRemaining === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [lastRequestedAt, secondsRemaining]);
  const markRequested = useCallback(() => {
    const time = Date.now();
    setLastRequestedAt(time);
    setNow(time);
  }, []);
  const canRequest = useCallback(
    () => emailResendSecondsRemaining(lastRequestedAt, Date.now()) === 0,
    [lastRequestedAt],
  );
  return { secondsRemaining, markRequested, canRequest };
}

export function useEmailLinkFragment(retainAccessToken = true) {
  const [store] = useState(() => createEmailLinkMemoryStore(retainAccessToken));
  const fragment = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined")
      store.capture(window);
  }, [store]);
  return { fragment, clearToken: store.clearToken };
}

/** Callbacks are admitted only for this mounted screen's exact request. */
export function useEmailRecoveryRequest() {
  useLocale();
  const activeRef = useRef(false);
  const flightRef = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      flightRef.current?.abort();
      flightRef.current = null;
    };
  }, []);
  const cancel = useCallback(() => {
    flightRef.current?.abort();
    flightRef.current = null;
    setPending(false);
    setError(null);
  }, []);
  const execute = useCallback(
    async <T>(
      work: (options: EmailAuthRequestOptions) => Promise<T>,
      onSuccess: (result: T) => Promise<void> | void,
      onFailure?: (error: unknown) => void,
    ) => {
      if (flightRef.current || !activeRef.current) return;
      const controller = new AbortController();
      flightRef.current = controller;
      const isCurrent = () =>
        activeRef.current &&
        flightRef.current === controller &&
        !controller.signal.aborted;
      setPending(true);
      setError(null);
      try {
        const result = await work({ signal: controller.signal, isCurrent });
        if (!isCurrent()) return;
        await onSuccess(result);
      } catch (failure) {
        if (!isCurrent()) return;
        setError(
          failure &&
            typeof failure === "object" &&
            "code" in failure &&
            isEmailAuthFailureCode(failure.code)
            ? EMAIL_AUTH_FAILURE_MESSAGES[failure.code]
            : t("auth.weCouldntCompleteThisRequestPlease"),
        );
        onFailure?.(failure);
      } finally {
        if (isCurrent()) {
          flightRef.current = null;
          setPending(false);
        }
      }
    },
    [],
  );
  return {
    pending,
    error: localizeFixedMessage(error, ["auth", "account"]),
    setError,
    execute,
    cancel,
  };
}
