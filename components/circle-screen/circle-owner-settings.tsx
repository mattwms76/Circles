import { featureText as pf } from "../../lib/profile-feature-copy";
import { ComposerPill as Pill } from "../composer-pill";
import { useRef, useState } from "react";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { trpc } from "../../lib/trpc";
import { useCircles } from "../../hooks/circles-context";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import {
  CIRCLE_CATEGORIES,
  normalizeCircleCategory,
} from "../../shared/circle-categories";
import type { Circle, Member } from "../../shared/social";
import { Button, C, Heading, Input, s, T } from "../circles-ui";
import { StatusMessage } from "../status-message";
import { circleCategoryLabel } from "../../lib/circle-category-label";
import { t } from "../../lib/i18n";
import { CircleInvitesManager } from "./circle-invites-manager";

export function CircleOwnerSettings({ circleId }: { circleId: number }) {
  const { user, authState } = useCircles();
  const actorId = user?.id ?? null;
  const circle = trpc.social.circle.useQuery(
    { id: circleId, viewerScope: actorId ?? undefined },
    {
      enabled: actorId !== null && authState === "authenticated",
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
      queryKeyHashFn: (key) => JSON.stringify(["circle-owner", actorId, key]),
    },
  );
  const fresh =
    circle.isFetchedAfterMount &&
    !circle.isFetching &&
    !circle.isError &&
    circle.data?.id === circleId &&
    authState === "authenticated";
  const isOwner =
    fresh && circle.data?.role === "owner" && circle.data.ownerId === actorId;
  const manager =
    fresh &&
    (circle.data?.role === "owner" || circle.data?.role === "moderator");
  if (!actorId) return null;
  return (
    <View style={{ gap: 16 }}>
      {circle.isError && (
        <>
          <StatusMessage
            tone="error"
            message={pf(
              "Circle permissions could not be checked. Settings and invitations are locked.",
            )}
          />
          <Button
            title={t("common.tryAgain")}
            secondary
            onPress={() => void circle.refetch()}
          />
        </>
      )}
      {circle.data?.role === "owner" && circle.data.ownerId === actorId && (
        <OwnerEditor
          key={`${actorId}:${circleId}`}
          actorId={actorId}
          circle={circle.data}
          authorized={!!isOwner}
          refreshAuthority={async () => {
            const result = await circle.refetch();
            return (
              !result.isError &&
              result.data?.id === circleId &&
              result.data.role === "owner" &&
              result.data.ownerId === actorId
            );
          }}
        />
      )}
      {manager && (
        <CircleInvitesManager
          key={`invites:${actorId}:${circleId}`}
          actorId={actorId}
          circleId={circleId}
        />
      )}
    </View>
  );
}

function OwnerEditor({
  actorId,
  circle,
  authorized,
  refreshAuthority,
}: {
  actorId: number;
  circle: Circle;
  authorized: boolean;
  refreshAuthority: () => Promise<boolean>;
}) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const boundary = useScopedUiOperation(actorId, `owner:${circle.id}`);
  const [name, setName] = useState(circle.name);
  const [description, setDescription] = useState(circle.description);
  const [category, setCategory] = useState(
    normalizeCircleCategory(circle.category),
  );
  const [privacy, setPrivacy] = useState(circle.privacy);
  const [target, setTarget] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<"transfer" | "delete" | null>(
    null,
  );
  const [deleteName, setDeleteName] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const members = trpc.social.membersPage.useInfiniteQuery(
    { circleId: circle.id, limit: 20, viewerScope: actorId },
    {
      enabled: authorized,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
      queryKeyHashFn: (key) => JSON.stringify(["owner-targets", actorId, key]),
    },
  );
  const eligible: Member[] =
    members.isFetchedAfterMount && !members.isError && !members.isFetching
      ? (members.data?.pages.flatMap((page) => page.items) ?? []).filter(
          (member) =>
            member.role !== "pending" &&
            member.role !== "owner" &&
            member.user.id !== actorId,
        )
      : [];
  const locked = pending || !authorized;
  async function perform(kind: "save" | "transfer" | "delete") {
    if (locked || busy.current) return;
    if (
      kind === "save" &&
      (name.trim().length < 2 ||
        name.trim().length > 140 ||
        !description.trim() ||
        description.trim().length > 5000 ||
        !category)
    ) {
      setMessage(
        pf("Enter a 2–140 character name, description and supported category."),
      );
      return;
    }
    if (
      kind === "transfer" &&
      (!target ||
        confirming !== "transfer" ||
        !eligible.some((member) => member.user.id === target))
    )
      return;
    if (
      kind === "delete" &&
      (confirming !== "delete" || deleteName !== circle.name)
    )
      return;
    const operation = boundary.capture();
    if (!operation) return;
    busy.current = true;
    setPending(true);
    setMessage(null);
    try {
      const allowed = await refreshAuthority();
      if (!boundary.isCurrent(operation)) return;
      if (!allowed)
        throw new Error(
          pf("Permissions changed. Refresh this circle before continuing."),
        );
      if (kind === "save")
        await utils.client.social.updateCircle.mutate({
          circleId: circle.id,
          name: name.trim(),
          description: description.trim(),
          category: category!,
          privacy,
          viewerScope: actorId,
        });
      if (kind === "transfer")
        await utils.client.social.transferCircle.mutate({
          circleId: circle.id,
          userId: target!,
          viewerScope: actorId,
        });
      if (kind === "delete")
        await utils.client.social.deleteCircle.mutate({
          circleId: circle.id,
          viewerScope: actorId,
        });
      if (!boundary.isCurrent(operation)) return;
      setConfirming(null);
      setDeleteName("");
      setMessage(
        kind === "save"
          ? pf("Circle settings saved.")
          : kind === "transfer"
            ? pf(
                "Ownership handed over. Your owner controls are no longer available.",
              )
            : pf("Circle deleted."),
      );
      void utils.social.circle.invalidate();
      void utils.social.circlesPage.invalidate();
      if (kind === "delete") router.replace("/circles");
    } catch {
      if (boundary.isCurrent(operation))
        setMessage(
          pf(
            "This action could not be confirmed. Refresh before retrying. Open reports, appeals or retained content can block deletion.",
          ),
        );
    } finally {
      busy.current = false;
      if (boundary.isCurrent(operation)) setPending(false);
    }
  }
  return (
    <View style={[s.card, { padding: 16, gap: 12 }]}>
      <Heading level={2} variant="sectionTitle">
        {pf("Owner settings")}
      </Heading>
      {!authorized && (
        <StatusMessage
          tone="info"
          message={pf("Checking current owner permissions…")}
        />
      )}
      <Input
        label={pf("Circle name")}
        value={name}
        maxLength={140}
        editable={!locked}
        onChangeText={setName}
      />
      <Input
        label={pf("Circle description")}
        value={description}
        maxLength={5000}
        multiline
        editable={!locked}
        onChangeText={setDescription}
      />
      <T variant="bodyStrong">{pf("Category")}</T>
      <View style={[s.row, { flexWrap: "wrap", gap: 8 }]}>
        {CIRCLE_CATEGORIES.map((item) => (
          <Pill
            key={item}
            title={circleCategoryLabel(item)}
            selected={category === item}
            disabled={locked}
            onPress={() => setCategory(item)}
          />
        ))}
      </View>
      <T variant="bodyStrong">{pf("Who can join")}</T>
      <View style={[s.row, { flexWrap: "wrap", gap: 8 }]}>
        {(["public", "private"] as const).map((value) => (
          <Pill
            key={value}
            title={
              value === "public" ? pf("Public") : pf("Private — host approval")
            }
            selected={privacy === value}
            disabled={locked}
            onPress={() => setPrivacy(value)}
          />
        ))}
      </View>
      <Button
        title={pf("Save circle settings")}
        loading={pending}
        disabled={locked || confirming !== null}
        onPress={() => void perform("save")}
      />
      <Button
        title={pf("Cancel settings changes")}
        secondary
        disabled={locked}
        onPress={() => {
          setName(circle.name);
          setDescription(circle.description);
          setCategory(normalizeCircleCategory(circle.category));
          setPrivacy(circle.privacy);
          setConfirming(null);
          setDeleteName("");
          setMessage(null);
        }}
      />
      <T variant="bodyStrong">{pf("Hand over ownership")}</T>
      <T variant="meta" style={{ color: C.secondary }}>
        {pf(
          "Choose an approved member. Current age, suspension and blocking eligibility is checked by the server before transfer.",
        )}
      </T>
      {members.isError ? (
        <>
          <StatusMessage
            tone="error"
            message={pf("Members could not be checked.")}
          />
          <Button
            title={pf("Retry members")}
            secondary
            onPress={() => void members.refetch()}
          />
        </>
      ) : (
        <View style={{ gap: 8 }}>
          {eligible.map((member) => (
            <Pill
              key={member.user.id}
              title={`${member.user.name} (@${member.user.handle})`}
              selected={target === member.user.id}
              disabled={locked}
              onPress={() => {
                setTarget(member.user.id);
                setConfirming(null);
              }}
            />
          ))}
          {!eligible.length && (
            <T variant="meta">
              {pf("No current approved successor is available in this page.")}
            </T>
          )}
          {members.hasNextPage && (
            <Button
              title={pf("Load more members")}
              secondary
              disabled={locked || members.isFetching}
              onPress={() => void members.fetchNextPage()}
            />
          )}
        </View>
      )}
      {confirming === "transfer" ? (
        <>
          <StatusMessage
            tone="info"
            message={pf(
              "Confirm handover? The selected member becomes owner and you become a moderator. This cannot be undone by you.",
            )}
          />
          <Button
            title={pf("Confirm ownership handover")}
            loading={pending}
            disabled={
              locked || !eligible.some((member) => member.user.id === target)
            }
            onPress={() => void perform("transfer")}
          />
        </>
      ) : (
        <Button
          title={pf("Review ownership handover")}
          secondary
          disabled={
            locked ||
            !target ||
            !eligible.some((member) => member.user.id === target)
          }
          onPress={() => setConfirming("transfer")}
        />
      )}
      <T variant="bodyStrong">{pf("Delete circle")}</T>
      <T variant="meta" style={{ color: C.secondary }}>
        {pf(
          "Deletion is permanent. Open review, appeals and retained third-party evidence block deletion; a blocked result does not mean this circle was deleted.",
        )}
      </T>
      {confirming === "delete" ? (
        <>
          <Input
            label={pf("Type {name} to confirm circle deletion", {
              name: circle.name,
            })}
            value={deleteName}
            editable={!locked}
            onChangeText={setDeleteName}
          />
          <Button
            title={pf("Confirm permanent circle deletion")}
            loading={pending}
            disabled={locked || deleteName !== circle.name}
            onPress={() => void perform("delete")}
          />
        </>
      ) : (
        <Button
          title={pf("Review circle deletion")}
          icon="trash-outline"
          secondary
          disabled={locked}
          onPress={() => {
            setConfirming("delete");
            setDeleteName("");
          }}
        />
      )}
      {confirming && (
        <Button
          title={t("common.cancel")}
          secondary
          disabled={pending}
          onPress={() => {
            setConfirming(null);
            setDeleteName("");
          }}
        />
      )}
      <StatusMessage message={message} tone="info" />
    </View>
  );
}
