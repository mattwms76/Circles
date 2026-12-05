import { featureText as pf } from "../lib/profile-feature-copy";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { trpc } from "../lib/trpc";
import { useCircles } from "../hooks/circles-context";
import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import { Button, T } from "./circles-ui";
import { StatusMessage } from "./status-message";

export function AgeVerificationProgress() {
  const { user } = useCircles();
  const actorId = user?.id ?? null;
  const boundary = useScopedUiOperation(actorId, "age-verification");
  const utils = trpc.useUtils();
  const progress = trpc.onboarding.ageVerification.useQuery(
    { viewerScope: actorId ?? undefined },
    {
      enabled: actorId !== null,
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
      refetchInterval: 15000,
      refetchIntervalInBackground: false,
      queryKeyHashFn: (key) =>
        JSON.stringify(["age-verification", actorId, key]),
    },
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const flight = useRef(false);
  const state =
    progress.isFetchedAfterMount && !progress.isError && !progress.isFetching
      ? progress.data
      : null;
  useEffect(() => {
    if (state?.state !== "verified" && state?.state !== "rejected") return;
    const operation = boundary.capture();
    if (operation && boundary.isCurrent(operation))
      void utils.onboarding.ageStatus.invalidate();
  }, [state?.state, actorId, boundary, utils.onboarding.ageStatus]);
  async function retry() {
    if (pending || flight.current || !actorId || !state?.retryAvailable) return;
    const operation = boundary.capture();
    if (!operation) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    try {
      await utils.client.onboarding.retryAgeVerification.mutate({
        viewerScope: actorId,
      });
      if (!boundary.isCurrent(operation)) return;
      await progress.refetch();
      if (boundary.isCurrent(operation))
        void utils.onboarding.ageStatus.invalidate();
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(
          pf(
            "Age verification could not be retried. Your account remains pending; try checking progress later.",
          ),
        );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <T>
        {pf(
          "Your immutable date of birth is not resubmitted or changed. A configured provider must confirm verification before access is allowed.",
        )}
      </T>
      {progress.isError && (
        <StatusMessage
          tone="error"
          message={pf(
            "Verification progress could not be checked. No cached result grants access.",
          )}
        />
      )}
      {state && (
        <StatusMessage
          tone="info"
          message={
            state.state === "pending"
              ? pf(
                  "Verification is pending. Provider configuration or availability may still be required.",
                )
              : state.state === "verified"
                ? pf("Verification confirmed. Refreshing account access…")
                : state.state === "rejected"
                  ? pf(
                      "Verification was not accepted. Account policy still applies.",
                    )
                  : pf("No verification request is available yet.")
          }
        />
      )}
      <Button
        title={pf("Check age verification progress")}
        secondary
        disabled={pending || progress.isFetching}
        onPress={() => void progress.refetch()}
      />
      <Button
        title={pf("Retry pending verification")}
        secondary
        disabled={pending || !state?.retryAvailable}
        loading={pending}
        onPress={() => void retry()}
      />
      {state?.retryAfterSeconds !== null &&
        state?.retryAfterSeconds !== undefined && (
          <T variant="meta">
            {pf("Retry guidance:")} {state.retryAfterSeconds} {pf("seconds.")}
          </T>
        )}
      <StatusMessage tone="error" message={message} />
    </View>
  );
}
