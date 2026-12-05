import { featureText as pf } from "../lib/profile-feature-copy";
import { View } from "react-native";
import { trpc } from "../lib/trpc";
import { GoogleAuthControl } from "./google-auth-control";
import { Button, Heading, T } from "./circles-ui";
import { StatusMessage } from "./status-message";

export function GoogleSecurityControls({ actorId }: { actorId: number }) {
  const status = trpc.account.googleSecurity.useQuery(undefined, {
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
    queryKeyHashFn: (key) => JSON.stringify(["google-security", actorId, key]),
  });
  const fresh =
    status.isFetchedAfterMount && !status.isFetching && !status.isError;
  return (
    <View style={{ gap: 12 }}>
      <Heading level={2} variant="sectionTitle">
        {pf("Google sign-in")}
      </Heading>
      {!fresh ? (
        <>
          <StatusMessage
            tone={status.isError ? "error" : "info"}
            message={
              status.isError
                ? pf(
                    "Google account security could not be checked. No cached linking state is used.",
                  )
                : pf("Checking Google account security…")
            }
          />
          <Button
            title={pf("Refresh Google account security")}
            secondary
            disabled={status.isFetching}
            onPress={() => void status.refetch()}
          />
        </>
      ) : (
        <>
          <T>
            {status.data?.linked === true
              ? pf(
                  "Google sign-in is explicitly linked to this Circles account.",
                )
              : status.data?.linked === false
                ? pf("Google sign-in is not linked to this account.")
                : pf("Google linking status is unavailable.")}
          </T>
          <T variant="meta">
            {pf(
              "Only a verified immutable Google identity and your current Circles account proof can link accounts. Matching email addresses never link accounts automatically.",
            )}
          </T>
          {status.data?.linked === false && (
            <GoogleAuthControl
              key={`google-link:${actorId}`}
              purpose="link"
              disabled={!status.data.availability.ready}
            />
          )}
          {!status.data?.availability.ready && (
            <StatusMessage
              tone="info"
              message={pf(
                "Google sign-in is unavailable until the service is enabled, configured and its private schema is ready.",
              )}
            />
          )}
          <T variant="meta">
            {pf(
              "Deleting a Circles account does not delete your Google account. Google upstream account erasure is unavailable.",
            )}
          </T>
        </>
      )}
    </View>
  );
}
