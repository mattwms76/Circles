import { featureText as pf } from "../../lib/profile-feature-copy";
import { useEffect, useRef, useState } from "react";
import { Platform, Share, View } from "react-native";
import { trpc } from "../../lib/trpc";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import {
  CIRCLE_INVITE_MIN_TTL_SECONDS,
  CIRCLE_INVITE_MAX_TTL_SECONDS,
  CIRCLE_INVITE_MAX_USES,
  type CircleInviteCreated,
} from "../../shared/circle-invites";
import { Button, Heading, Input, s, T } from "../circles-ui";
import { StatusMessage } from "../status-message";
import { t } from "../../lib/i18n";

export function CircleInvitesManager({
  actorId,
  circleId,
}: {
  actorId: number;
  circleId: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const utils = trpc.useUtils();
  const boundary = useScopedUiOperation(actorId, `invites:${circleId}`);
  const inventory = trpc.social.invitesPage.useInfiniteQuery(
    { circleId, viewerScope: actorId },
    {
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
      queryKeyHashFn: (key) => JSON.stringify(["invites", actorId, key]),
    },
  );
  const [ttl, setTtl] = useState("86400");
  const [uses, setUses] = useState("10");
  const [created, setCreated] = useState<CircleInviteCreated | null>(null);
  const [revokeId, setRevokeId] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [ambiguous, setAmbiguous] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const flight = useRef(false);
  const fresh =
    inventory.isFetchedAfterMount &&
    !inventory.isFetching &&
    !inventory.isError;
  const items = fresh
    ? (inventory.data?.pages.flatMap((page) => page.items) ?? [])
    : [];
  async function write(kind: "create" | "revoke") {
    if (pending || flight.current || !fresh) return;
    const expiresInSeconds = Number(ttl),
      maxUses = Number(uses);
    if (
      kind === "create" &&
      (!/^\d+$/.test(ttl) ||
        !/^\d+$/.test(uses) ||
        !Number.isInteger(expiresInSeconds) ||
        expiresInSeconds < CIRCLE_INVITE_MIN_TTL_SECONDS ||
        expiresInSeconds > CIRCLE_INVITE_MAX_TTL_SECONDS ||
        maxUses < 1 ||
        maxUses > CIRCLE_INVITE_MAX_USES)
    ) {
      setMessage(pf("Use a lifetime of 300–604800 seconds and 1–100 uses."));
      return;
    }
    if (kind === "create" && ambiguous) return;
    const inviteId = revokeId;
    if (kind === "revoke" && !inviteId) return;
    const operation = boundary.capture();
    if (!operation) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    let issued = false;
    try {
      const current = await utils.client.social.circle.query({
        id: circleId,
        viewerScope: actorId,
      });
      if (!boundary.isCurrent(operation)) return;
      if (
        current.id !== circleId ||
        (current.role !== "owner" && current.role !== "moderator")
      )
        throw new Error(pf("Current manager permission is required."));
      if (kind === "create") {
        issued = true;
        const result = await utils.client.social.createInvite.mutate({
          circleId,
          expiresInSeconds,
          maxUses,
          viewerScope: actorId,
        });
        if (!boundary.isCurrent(operation)) return;
        setCreated(result);
        setMessage(
          pf(
            "Invitation created. Save or share this link now; its token is returned only once.",
          ),
        );
      } else {
        await utils.client.social.revokeInvite.mutate({
          circleId,
          inviteId: inviteId!,
          viewerScope: actorId,
        });
        if (!boundary.isCurrent(operation)) return;
        if (created?.inviteId === inviteId) setCreated(null);
        setRevokeId(null);
        setMessage(
          pf(
            "Invitation revoked. Previously accepted memberships are not removed.",
          ),
        );
      }
      if (boundary.isCurrent(operation)) void inventory.refetch();
    } catch {
      if (!boundary.isCurrent(operation)) return;
      if (issued) setAmbiguous(true);
      setMessage(
        issued
          ? pf(
              "The issue response was not confirmed. It may have committed. Refresh the inventory and revoke any unwanted invitation before deliberately issuing a new link; the old token cannot be recovered.",
            )
          : pf(
              "This action could not be confirmed. Refresh permissions and invitation inventory before retrying.",
            ),
      );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  async function share() {
    const operation = boundary.capture();
    const value = created;
    if (
      !operation ||
      !value ||
      pending ||
      Date.parse(value.expiresAt) <= Date.now()
    )
      return;
    const link =
      Platform.OS === "web" && typeof window !== "undefined"
        ? `${window.location.origin}${value.path}`
        : value.deepLink;
    try {
      if (boundary.isCurrent(operation))
        await Share.share({ title: pf("Circles invitation"), message: link });
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(
          pf(
            "Sharing could not open. The link remains available here until you leave this screen.",
          ),
        );
    }
  }
  return (
    <View style={[s.card, { padding: 16, gap: 12 }]}>
      <Heading level={2} variant="sectionTitle">
        {pf("Invite people")}
      </Heading>
      <T variant="meta">
        {pf(
          "Private circles still require host approval. An invitation does not bypass age checks, bans or account policy.",
        )}
      </T>
      <Input
        label={pf("Invitation lifetime in seconds")}
        keyboardType="number-pad"
        value={ttl}
        editable={!pending}
        onChangeText={setTtl}
        maxLength={6}
      />
      <Input
        label={pf("Maximum invitation uses")}
        keyboardType="number-pad"
        value={uses}
        editable={!pending}
        onChangeText={setUses}
        maxLength={3}
      />
      <Button
        title={pf("Create invitation")}
        disabled={pending || !fresh || ambiguous}
        loading={pending}
        onPress={() => void write("create")}
      />
      {created && (
        <View style={{ gap: 8 }}>
          <T variant="meta">
            {pf("Expires")} {new Date(created.expiresAt).toLocaleString()} ·{" "}
            {created.maxUses} {pf("uses maximum")}
          </T>
          <T selectable accessibilityLabel={pf("One-time invitation link")}>
            {Platform.OS === "web" && typeof window !== "undefined"
              ? `${window.location.origin}${created.path}`
              : created.deepLink}
          </T>
          <Button
            title={pf("Share invitation link")}
            secondary
            disabled={pending}
            onPress={() => void share()}
          />
          <Button
            title={pf("Hide one-time link")}
            secondary
            disabled={pending}
            onPress={() => setCreated(null)}
          />
        </View>
      )}
      <Heading level={3} variant="cardTitle">
        {pf("Invitation inventory")}
      </Heading>
      {inventory.isError && (
        <StatusMessage
          tone="error"
          message={pf(
            "Invitation inventory could not be checked. No cached invitation authority is used.",
          )}
        />
      )}
      <Button
        title={pf("Refresh invitation inventory")}
        secondary
        disabled={pending || inventory.isFetching}
        loading={inventory.isFetching}
        onPress={() => void inventory.refetch()}
      />
      {ambiguous && (
        <Button
          title={pf("I reviewed the inventory — allow a new invitation")}
          secondary
          disabled={pending || !fresh}
          onPress={() => setAmbiguous(false)}
        />
      )}
      {items.map((item) => (
        <View key={item.inviteId} style={{ gap: 8 }}>
          <T variant="meta">
            {pf("Invitation")} #{item.inviteId} · {item.uses}/{item.maxUses}{" "}
            {pf("uses")} ·{" "}
            {item.revokedAt
              ? pf("Revoked")
              : Date.parse(item.expiresAt) <= now
                ? pf("Expired")
                : pf("Active")}
          </T>
          {!item.revokedAt && (
            <Button
              title={pf("Revoke invitation #{id}", { id: item.inviteId })}
              secondary
              disabled={pending || !fresh}
              onPress={() => setRevokeId(item.inviteId)}
            />
          )}
        </View>
      ))}
      {fresh && !items.length && (
        <T variant="meta">{pf("No invitations in this page.")}</T>
      )}
      {inventory.hasNextPage && (
        <Button
          title={pf("Load more invitations")}
          secondary
          disabled={pending || inventory.isFetching}
          onPress={() => void inventory.fetchNextPage()}
        />
      )}
      {revokeId && (
        <View style={{ gap: 8 }}>
          <StatusMessage
            tone="info"
            message={pf(
              "Revoke invitation #{id}? The link will stop admitting new members; existing membership is unchanged.",
              { id: revokeId },
            )}
          />
          <Button
            title={pf("Confirm invitation revocation")}
            loading={pending}
            disabled={pending || !fresh}
            onPress={() => void write("revoke")}
          />
          <Button
            title={t("common.cancel")}
            secondary
            disabled={pending}
            onPress={() => setRevokeId(null)}
          />
        </View>
      )}
      <StatusMessage message={message} tone="info" />
    </View>
  );
}
