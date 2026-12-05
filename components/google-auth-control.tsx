import { featureText as pf } from "../lib/profile-feature-copy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, C, T } from "./circles-ui";
import { StatusMessage } from "./status-message";
import { useCircles } from "../hooks/circles-context";
import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import {
  getGoogleAuthAvailability,
  startGoogleAuth,
  cancelAndDrainGoogleAuth,
} from "../lib/google-auth-client";
import { cancelAndDrainEmailAuthRequests } from "../lib/email-auth-client";
import type {
  GoogleAuthAvailability,
  GoogleAuthPurpose,
} from "../shared/auth-lifecycle";
import { t } from "../lib/i18n";

export function GoogleAuthControl({
  purpose,
  disabled = false,
  onPendingChange,
}: {
  purpose: GoogleAuthPurpose;
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { user, authState } = useCircles();
  const actorId = user?.id ?? null;
  const boundary = useScopedUiOperation(actorId, `google:${purpose}`);
  const [availability, setAvailability] =
    useState<GoogleAuthAvailability | null>(null);
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flight = useRef(false);
  const mounted = useRef(false);
  const actor = useRef(actorId);
  useLayoutEffect(() => {
    actor.current = actorId;
  }, [actorId]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    void getGoogleAuthAvailability()
      .then(
        (value) => {
          if (current) setAvailability(value);
        },
        () => {
          if (current)
            setError(pf("Google sign-in availability could not be checked."));
        },
      )
      .finally(() => {
        if (current) setChecking(false);
      });
    return () => {
      current = false;
    };
  }, []);
  async function retry() {
    if (flight.current) return;
    const operation = boundary.capture();
    if (!operation) return;
    setChecking(true);
    setError(null);
    setAvailability(null);
    try {
      const value = await getGoogleAuthAvailability();
      if (boundary.isCurrent(operation)) setAvailability(value);
    } catch {
      if (boundary.isCurrent(operation))
        setError(pf("Google sign-in availability could not be checked."));
    } finally {
      if (boundary.isCurrent(operation)) setChecking(false);
    }
  }
  async function start() {
    if (
      disabled ||
      checking ||
      !availability?.ready ||
      flight.current ||
      authState === "checking" ||
      authState === "error"
    )
      return;
    const operation = boundary.capture();
    if (!operation || (purpose !== "sign_in" && operation.actorId === null))
      return;
    flight.current = true;
    setPending(true);
    setError(null);
    onPendingChange?.(true);
    try {
      await cancelAndDrainEmailAuthRequests();
      if (!boundary.isCurrent(operation)) return;
      await startGoogleAuth(purpose, {
        getActor: () => actor.current,
        isMounted: () => mounted.current && boundary.isCurrent(operation),
      });
      // Pending deliberately remains until callback/cancel: no local claim of provider success.
    } catch {
      if (boundary.isCurrent(operation)) {
        setError(
          pf("Google could not open. Try again or use another sign-in method."),
        );
        setPending(false);
        flight.current = false;
        onPendingChange?.(false);
      }
    }
  }
  async function cancel() {
    const operation = boundary.capture();
    try {
      await cancelAndDrainGoogleAuth();
    } catch {
      if (operation && boundary.isCurrent(operation))
        setError(
          pf(
            "Google cancellation could not clear owned storage. Retry cancellation before changing sign-in methods.",
          ),
        );
      return;
    }
    if (!operation || !boundary.isCurrent(operation)) return;
    flight.current = false;
    setPending(false);
    onPendingChange?.(false);
  }
  const title =
    purpose === "link"
      ? pf("Link Google sign-in")
      : purpose === "delete"
        ? pf("Verify Google for account deletion")
        : pf("Continue with Google");
  return (
    <View style={{ gap: 8 }}>
      <Button
        title={title}
        accessibilityLabel={title}
        secondary
        disabled={
          disabled ||
          checking ||
          pending ||
          !availability?.ready ||
          authState === "checking" ||
          authState === "error"
        }
        loading={checking || pending}
        onPress={() => void start()}
      />
      {!checking && !availability?.ready && (
        <T variant="meta" style={{ color: C.secondary }}>
          {pf("Google sign-in is unavailable")}
          {availability?.reason === "configuration" ||
          availability?.reason === "schema"
            ? pf(" until the service is configured and ready")
            : pf(" right now")}
          .
        </T>
      )}
      {pending && (
        <>
          <StatusMessage
            tone="info"
            message={pf(
              "Complete the secure Google handoff, or cancel. No accounts are linked by matching email.",
            )}
          />
          <Button
            title={t("common.cancel")}
            secondary
            onPress={() => void cancel()}
          />
        </>
      )}
      {error && (
        <>
          <StatusMessage tone="error" message={error} />
          <Button
            title={t("common.tryAgain")}
            secondary
            disabled={checking || pending}
            onPress={() => void retry()}
          />
        </>
      )}
    </View>
  );
}
