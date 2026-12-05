import { featureText as pf } from "../../lib/profile-feature-copy";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AppShell } from "../../components/app-shell";
import {
  Button,
  C,
  Empty,
  Heading,
  Loading,
  T,
} from "../../components/circles-ui";
import { StatusMessage } from "../../components/status-message";
import { useCircles } from "../../hooks/circles-context";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import { trpc } from "../../lib/trpc";
import { rememberInviteAuthIntent } from "../../lib/invite-intent";
import { isCircleInviteToken } from "../../shared/circle-invites";
import { circleCategoryLabel } from "../../lib/circle-category-label";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function InviteLanding() {
  useLocale();
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  const { user } = useCircles();
  if (!isCircleInviteToken(token))
    return (
      <AppShell sidebar={false}>
        <Empty
          title={pf("Invitation unavailable")}
          text={pf(
            "Check the original invitation link or ask a circle host for a new invitation.",
          )}
        />
      </AppShell>
    );
  return (
    <InviteLandingInstance
      key={`${user?.id ?? "guest"}:${token}`}
      token={token}
    />
  );
}
function InviteLandingInstance({ token }: { token: string }) {
  const { user, authState, showLogin } = useCircles();
  const actorId = user?.id ?? null;
  const router = useRouter();
  const boundary = useScopedUiOperation(actorId, `invite:${token}`);
  const utils = trpc.useUtils();
  const preview = trpc.social.previewInvite.useQuery(
    { token, viewerScope: actorId },
    {
      enabled: authState === "guest" || authState === "authenticated",
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
    },
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [joinedCircle, setJoinedCircle] = useState<number | null>(null);
  const flight = useRef(false);
  const fresh =
    preview.isFetchedAfterMount && !preview.isFetching && !preview.isError;
  const data = fresh ? preview.data : undefined;
  async function signIn() {
    const operation = boundary.capture();
    if (!operation || flight.current) return;
    try {
      await rememberInviteAuthIntent(token, actorId, () =>
        boundary.isCurrent(operation),
      );
      if (boundary.isCurrent(operation)) showLogin();
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(
          pf(
            "The invitation could not be retained safely. Stay on this page and try sign-in again.",
          ),
        );
    }
  }
  async function accept() {
    if (
      !fresh ||
      pending ||
      flight.current ||
      !actorId ||
      data?.status !== "ready" ||
      !["join", "request_approval"].includes(data.action)
    )
      return;
    const operation = boundary.capture();
    if (!operation) return;
    const circleId = data.circle.id;
    flight.current = true;
    setPending(true);
    setMessage(null);
    try {
      const current = await utils.client.social.previewInvite.query({
        token,
        viewerScope: actorId,
      });
      if (!boundary.isCurrent(operation)) return;
      if (
        current.status !== "ready" ||
        current.circle.id !== circleId ||
        !["join", "request_approval"].includes(current.action)
      ) {
        setMessage(
          pf(
            "This invitation changed. Refresh its preview before choosing again.",
          ),
        );
        void preview.refetch();
        return;
      }
      const result = await utils.client.social.acceptInvite.mutate({
        token,
        viewerScope: actorId,
      });
      if (!boundary.isCurrent(operation)) return;
      if (result.circleId !== circleId)
        throw new Error(pf("Invitation result did not match."));
      if (result.outcome === "joined" && result.joined) {
        setJoinedCircle(circleId);
        setMessage(pf("You joined this circle."));
      } else if (result.outcome === "pending")
        setMessage(
          pf(
            "Your request is pending host approval. The invitation does not grant private circle access.",
          ),
        );
      else
        setMessage(
          pf(
            "The original membership is no longer active. This invitation does not restore cancelled membership. Ask a host for help.",
          ),
        );
      void preview.refetch();
      void utils.social.circlesPage.invalidate();
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(
          pf(
            "Acceptance could not be confirmed. Refresh this invitation under your current account before retrying; it may already be joined or pending.",
          ),
        );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  return (
    <AppShell title={pf("Circle invitation")} sidebar={false}>
      <View style={{ gap: 16 }}>
        <Heading variant="title">{pf("A place for your people")}</Heading>
        {authState === "checking" || preview.isLoading ? (
          <Loading />
        ) : preview.isError || authState === "error" ? (
          <Empty
            title={pf("Invitation could not be checked")}
            text={pf(
              "No cached invitation grants access. Check your connection and try again.",
            )}
            action={t("common.tryAgain")}
            onAction={() => void preview.refetch()}
          />
        ) : data?.status === "unavailable" ? (
          <Empty
            title={pf("Invitation unavailable")}
            text={pf(
              "This link may be expired, exhausted, revoked or unavailable to this account. Ask the host for a new link.",
            )}
          />
        ) : data?.status === "authentication_required" ? (
          <>
            <T>
              {pf(
                "Sign in to preview this invitation. No account will be linked by matching email and joining is always your choice.",
              )}
            </T>
            <Button title={t("common.signIn")} onPress={() => void signIn()} />
          </>
        ) : data?.status === "age_required" ? (
          <>
            <T>
              {pf(
                "Complete the required account and age checks, then refresh this invitation. An invitation never bypasses those checks.",
              )}
            </T>
            <Button
              title={pf("Refresh invitation after account checks")}
              secondary
              onPress={() => void preview.refetch()}
            />
          </>
        ) : data?.status === "ready" ? (
          <>
            <Heading level={2} variant="sectionTitle">
              {data.circle.name}
            </Heading>
            <T>{data.circle.description}</T>
            <T variant="meta" style={{ color: C.secondary }}>
              {circleCategoryLabel(data.circle.category)} ·{" "}
              {data.circle.privacy === "private"
                ? pf("Private — host approval required")
                : pf("Public")}
            </T>
            <T variant="meta">
              {pf("Invitation expires")}{" "}
              {new Date(data.expiresAt).toLocaleString()}
            </T>
            {data.action === "already_member" ? (
              <Button
                title={pf("Open circle")}
                onPress={() => router.push(`/circle/${data.circle.id}`)}
              />
            ) : data.action === "pending" ? (
              <StatusMessage
                tone="info"
                message={pf("Your request is pending host approval.")}
              />
            ) : (
              <Button
                title={
                  data.action === "request_approval"
                    ? pf("Request host approval")
                    : pf("Accept invitation and join")
                }
                disabled={pending || !fresh}
                loading={pending}
                onPress={() => void accept()}
              />
            )}
          </>
        ) : (
          <StatusMessage
            message={pf("Checking this invitation under your current account…")}
            tone="info"
          />
        )}
        <StatusMessage message={message} tone="info" />
        {joinedCircle && (
          <Button
            title={pf("Open joined circle")}
            secondary
            disabled={pending}
            onPress={() => router.push(`/circle/${joinedCircle}`)}
          />
        )}
        <Button
          title={pf("Refresh invitation")}
          secondary
          disabled={pending || preview.isFetching}
          onPress={() => void preview.refetch()}
        />
        <Button
          title={t("common.cancel")}
          secondary
          disabled={pending}
          onPress={() => router.replace("/circles")}
        />
      </View>
    </AppShell>
  );
}
