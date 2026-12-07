import { useState } from "react";
import { View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { Button, C, Input, Pill, s, T } from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { assetBase64 } from "../../lib/media";
import { MAX_UPLOAD_BYTES } from "../../shared/limits";
import { t } from "../../lib/i18n";
import { circleCategoryLabel } from "../../lib/i18n/labels";
import { trpc } from "../../lib/trpc";
import {
  CIRCLE_CATEGORIES,
  normalizeCircleCategory,
  type CircleCategory,
} from "../../shared/circle-categories";
import type { Circle, Member } from "../../shared/social";

function ownerOnly(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("data" in error)) return false;
  const data = (error as { data?: { code?: string } }).data;
  return data?.code === "FORBIDDEN";
}

/**
 * Owner-only circle settings. Moderators and members never receive this component.
 * The server still rejects a non-owner, and a forbidden response stays a catalog sentence.
 */
export function CircleManageSettings({
  group,
  memberItems,
}: {
  group: Circle;
  memberItems: Member[];
}) {
  const router = useRouter();
  const { notify } = useCircles();
  const utils = trpc.useUtils();
  const updateCircle = trpc.social.updateCircle.useMutation();
  const transferCircle = trpc.social.transferCircle.useMutation();
  const deleteCircle = trpc.social.deleteCircle.useMutation();
  const upload = trpc.social.upload.useMutation();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [category, setCategory] = useState<CircleCategory>(
    normalizeCircleCategory(group.category) ?? "Lifestyle",
  );
  const [privacy, setPrivacy] = useState<"public" | "private">(group.privacy);
  const [cover, setCover] = useState<string | null>(null);
  const [confirmTransferId, setConfirmTransferId] = useState<number | null>(
    null,
  );
  const [deleteName, setDeleteName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "save" | "cover" | "transfer" | "delete" | null
  >(null);

  const candidates = memberItems.filter(
    (member) => member.role === "member" || member.role === "moderator",
  );
  const confirmTarget = candidates.find(
    (member) => member.user.id === confirmTransferId,
  );

  async function refreshCircle() {
    await utils.social.circle.invalidate({ id: group.id });
    await utils.social.membersPage.invalidate();
  }

  function report(caught: unknown) {
    setError(
      ownerOnly(caught)
        ? t("circle.onlyTheOwnerCanChangeThese")
        : t("circle.thatChangeCouldNotBeSaved"),
    );
  }

  async function saveDetails() {
    const changes: {
      name?: string;
      description?: string;
      category?: CircleCategory;
      privacy?: "public" | "private";
      image?: string;
    } = {};
    const nextName = name.trim();
    const nextDescription = description.trim();
    if (nextName !== group.name) changes.name = nextName;
    if (nextDescription !== group.description)
      changes.description = nextDescription;
    if (category !== (normalizeCircleCategory(group.category) ?? category))
      changes.category = category;
    if (privacy !== group.privacy) changes.privacy = privacy;
    if (cover) changes.image = cover;
    if (Object.keys(changes).length === 0) return;
    setBusy("save");
    setError(null);
    try {
      await updateCircle.mutateAsync({ circleId: group.id, ...changes });
      await refreshCircle();
      notify(t("circle.circleDetailsSaved"));
    } catch (caught) {
      report(caught);
    } finally {
      setBusy(null);
    }
  }

  async function chooseCover() {
    setBusy("cover");
    setError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        base64: true,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mimeType =
        asset.mimeType || (asset.type === "video" ? "video/mp4" : "image/jpeg");
      if (
        mimeType !== "image/jpeg" &&
        mimeType !== "image/png" &&
        mimeType !== "image/webp"
      ) {
        setError(t("circle.circleCoversNeedAJpegPng"));
        return;
      }
      if (asset.fileSize && asset.fileSize > MAX_UPLOAD_BYTES) {
        setError(
          t("circle.chooseMediaNoLargerThanMib", {
            maxUploadMb: Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024)),
          }),
        );
        return;
      }
      const uploaded = await upload.mutateAsync({
        base64: await assetBase64(asset),
        mimeType,
      });
      setCover(uploaded.url);
      notify(t("circle.coverReady"));
    } catch (caught) {
      report(caught);
    } finally {
      setBusy(null);
    }
  }

  async function handOver() {
    if (!confirmTarget) return;
    setBusy("transfer");
    setError(null);
    try {
      await transferCircle.mutateAsync({
        circleId: group.id,
        userId: confirmTarget.user.id,
      });
      await refreshCircle();
      notify(t("circle.ownershipHandedTo", { name: confirmTarget.user.name }));
      setConfirmTransferId(null);
    } catch (caught) {
      report(caught);
    } finally {
      setBusy(null);
    }
  }

  async function removeCircle() {
    if (deleteName !== group.name) return;
    setBusy("delete");
    setError(null);
    try {
      await deleteCircle.mutateAsync({ circleId: group.id });
      notify(t("circle.circleDeleted"));
      router.replace("/circles");
    } catch (caught) {
      report(caught);
      setBusy(null);
    }
  }

  return (
    <View style={[s.card, { padding: 16, gap: 14 }]}>
      <T style={{ fontSize: 17, fontWeight: "700" }}>
        {t("circle.circleSettings")}
      </T>
      <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
        {t("circle.onlyTheOwnerSeesThese")}
      </T>
      {error ? (
        <T style={{ color: C.coral, fontSize: 14, lineHeight: 21 }}>{error}</T>
      ) : null}
      <Input
        label={t("circle.circleName")}
        value={name}
        onChangeText={setName}
        accessibilityLabel={t("circle.circleName")}
      />
      <Input
        label={t("circle.description")}
        value={description}
        onChangeText={setDescription}
        multiline
        accessibilityLabel={t("circle.description")}
      />
      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        {CIRCLE_CATEGORIES.map((item) => (
          <Pill
            key={item}
            title={circleCategoryLabel(item)}
            selected={category === item}
            onPress={() => setCategory(item)}
          />
        ))}
      </View>
      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Pill
          title={t("create.publicAnyoneCanJoin")}
          selected={privacy === "public"}
          onPress={() => setPrivacy("public")}
        />
        <Pill
          title={t("create.privateApprovalNeeded")}
          selected={privacy === "private"}
          onPress={() => setPrivacy("private")}
        />
      </View>
      <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
        {privacy === "public"
          ? t("circle.publicAnyoneCanFind")
          : t("circle.privateNewPeopleAsk")}
      </T>
      <Button
        title={
          busy === "cover" ? t("circle.choosingCover") : t("circle.changeCover")
        }
        secondary
        loading={busy === "cover"}
        disabled={busy !== null}
        onPress={() => void chooseCover()}
      />
      <Button
        title={
          busy === "save"
            ? t("circle.savingCircleDetails")
            : t("circle.saveCircleDetails")
        }
        loading={busy === "save"}
        disabled={
          busy !== null || name.trim().length < 2 || !description.trim()
        }
        onPress={() => void saveDetails()}
      />

      <T style={{ fontSize: 17, fontWeight: "700", marginTop: 8 }}>
        {t("circle.handOverOwnership")}
      </T>
      <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
        {t("circle.handOverNote")}
      </T>
      {candidates.length === 0 ? (
        <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
          {t("circle.noOneElseToHandThisTo")}
        </T>
      ) : (
        <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
          {candidates.map((member) => (
            <Pill
              key={member.user.id}
              title={member.user.name}
              selected={confirmTransferId === member.user.id}
              onPress={() => setConfirmTransferId(member.user.id)}
            />
          ))}
        </View>
      )}
      {confirmTarget ? (
        <T style={{ fontSize: 14, lineHeight: 21 }}>
          {t("circle.confirmHandOver", { name: confirmTarget.user.name })}
        </T>
      ) : null}
      <Button
        title={
          busy === "transfer" ? t("circle.handingOver") : t("circle.handOver")
        }
        secondary
        loading={busy === "transfer"}
        disabled={busy !== null || !confirmTarget}
        onPress={() => void handOver()}
      />

      <T style={{ fontSize: 17, fontWeight: "700", marginTop: 8 }}>
        {t("circle.deleteThisCircle")}
      </T>
      <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
        {t("circle.deleteCircleNote")}
      </T>
      <Input
        label={t("circle.typeTheCircleName")}
        value={deleteName}
        onChangeText={setDeleteName}
        accessibilityLabel={t("circle.typeTheCircleName")}
      />
      <Button
        title={
          busy === "delete"
            ? t("circle.deletingCircle")
            : t("circle.deleteCircle")
        }
        secondary
        loading={busy === "delete"}
        disabled={busy !== null || deleteName !== group.name}
        onPress={() => void removeCircle()}
      />
    </View>
  );
}
