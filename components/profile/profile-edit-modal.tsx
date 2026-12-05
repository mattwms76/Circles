import { featureText as pf } from "../../lib/profile-feature-copy";
// Extracted from profile-screen.tsx so the screen file stays reviewable. Behaviour unchanged.
import { useEffect, useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import { assetBase64, supportedMime } from "../../lib/media";
import { trpc } from "../../lib/trpc";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import { createAvatarUploadLifecycle } from "../../lib/avatar-upload-lifecycle";
import { UserAvatar } from "../user-avatar";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  View,
} from "react-native";

import {
  A26_PROFILE_BIO_MAX_LENGTH,
  A26_PROFILE_HANDLE_MAX_LENGTH,
  A26_PROFILE_NAME_MAX_LENGTH,
  hasA26ProfileDraftErrors,
  normalizeA26ProfileDraft,
  validateA26ProfileDraft,
} from "../../lib/profile-draft";
import { StatusMessage } from "../status-message";
import { SPACE } from "../../lib/ui-scales";
import { Heading, Button, C, IconButton, Input, s } from "../circles-ui";
import { t } from "../../lib/i18n";

export function ProfileEditModal({
  profile,
  accountId,
  canEdit = true,
  editorOuterPadding,
  topInset,
  bottomInset,
  saving,
  saveError,
  onClose,
  onSave,
  onDraftChange,
}: {
  profile: {
    name: string;
    handle: string;
    bio?: string | null;
    avatar?: string;
  };
  accountId: number;
  canEdit?: boolean;
  editorOuterPadding: number;
  topInset: number;
  bottomInset: number;
  saving: boolean;
  saveError: string | null;
  onClose: () => void;
  onSave: (draft: {
    name: string;
    handle: string;
    bio: string;
    avatar?: string;
  }) => Promise<boolean>;
  onDraftChange: () => void;
}) {
  const utils = trpc.useUtils();
  const boundary = useScopedUiOperation(accountId, "profile-avatar");
  const [lifecycle] = useState(() =>
    createAvatarUploadLifecycle(({ url, actorId }) =>
      utils.client.social.discardUpload.mutate({ url, viewerScope: actorId }),
    ),
  );
  const flight = useRef(false);
  const [avatar, setAvatar] = useState<string | undefined>();
  const [uploading, setUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  useEffect(() => {
    lifecycle.reopen();
    return () => lifecycle.close();
  }, [lifecycle]);
  const locked = saving || uploading || !canEdit;
  async function chooseAvatar() {
    if (locked || flight.current) return;
    const operation = boundary.capture();
    if (!operation) return;
    flight.current = true;
    const ticket = lifecycle.begin();
    setUploading(true);
    setAvatarError(null);
    try {
      if (Platform.OS !== "web") {
        const permission =
          await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!boundary.isCurrent(operation)) return;
        if (!permission.granted)
          throw new Error(
            pf("Allow photo library access to choose a profile photo."),
          );
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        base64: true,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (!boundary.isCurrent(operation) || picked.canceled) return;
      const asset = picked.assets[0];
      const mimeType = supportedMime(asset);
      if (mimeType === "video/mp4")
        throw new Error(pf("Choose a JPEG, PNG or WebP profile photo."));
      const base64 = await assetBase64(asset);
      if (!boundary.isCurrent(operation)) return;
      const result = await utils.client.social.upload.mutate({
        base64,
        mimeType,
        viewerScope: accountId,
      });
      if (!boundary.isCurrent(operation)) {
        // Affinity rejects replacement-account transport; the server reclaimer
        // handles uploads whose original authority is no longer available.
        await utils.client.social.discardUpload
          .mutate({ url: result.url, viewerScope: accountId })
          .catch(() => undefined);
        return;
      }
      if (lifecycle.adopt({ url: result.url, actorId: accountId }, ticket)) {
        setAvatar(result.url);
        onDraftChange();
      }
    } catch {
      if (boundary.isCurrent(operation))
        setAvatarError(
          pf(
            "Your photo could not be uploaded. Check photo permissions, format and connection, then try again.",
          ),
        );
    } finally {
      flight.current = false;
      if (boundary.isCurrent(operation)) setUploading(false);
    }
  }
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [errors, setErrors] = useState<{
    name?: string;
    handle?: string;
    bio?: string;
  }>({});

  function updateDraftField(field: "name" | "handle" | "bio", value: string) {
    if (field === "name") setName(value);
    if (field === "handle") setHandle(value);
    if (field === "bio") setBio(value);
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
    onDraftChange();
  }

  async function submitDraft() {
    if (locked || flight.current) return;
    const draft = normalizeA26ProfileDraft({ name, handle, bio });
    const nextErrors = validateA26ProfileDraft(draft);
    setErrors(nextErrors);
    if (hasA26ProfileDraftErrors(nextErrors)) return;
    const uploaded = avatar;
    const saved = await onSave({
      ...draft,
      ...(uploaded ? { avatar: uploaded } : {}),
    });
    if (saved && uploaded) lifecycle.claimed(uploaded);
  }

  return (
    <Modal
      accessibilityLabel={t("profile.editProfile")}
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!saving) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#19201B88",
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: editorOuterPadding,
            paddingVertical: Math.max(SPACE[16], topInset),
          }}
        >
          <ScrollView
            testID="profile-editor-scroll"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            style={{
              width: "100%",
              maxWidth: 420,
              maxHeight: "100%",
              flexGrow: 0,
              flexShrink: 1,
              minHeight: 0,
              backgroundColor: C.paper,
              borderRadius: 23,
            }}
            contentContainerStyle={{
              padding: SPACE[20],
              gap: SPACE[16],
              paddingBottom: Math.max(SPACE[20], bottomInset + SPACE[20]),
            }}
          >
            <View style={[s.between, { gap: SPACE[12] }]}>
              <Heading variant="sectionTitle" style={{ flex: 1, minWidth: 0 }}>
                {t("profile.makeItYou")}
              </Heading>
              <IconButton
                icon="close"
                label={t("profile.closeProfileEditor")}
                disabled={saving}
                onPress={onClose}
              />
            </View>
            <View style={{ gap: 10, alignItems: "flex-start" }}>
              <UserAvatar
                uri={avatar ?? profile.avatar ?? ""}
                name={name}
                size={79}
                userId={accountId}
              />
              <Button
                title={
                  avatar
                    ? pf("Replace profile photo")
                    : pf("Choose profile photo")
                }
                secondary
                loading={uploading}
                disabled={locked}
                onPress={() => void chooseAvatar()}
              />
              {avatar && (
                <Button
                  title={pf("Discard photo change")}
                  secondary
                  disabled={locked}
                  onPress={() => {
                    lifecycle.clear();
                    setAvatar(undefined);
                    onDraftChange();
                  }}
                />
              )}
              <StatusMessage message={avatarError} tone="error" />
            </View>
            <Input
              editable={!locked}
              label={t("profile.yourName")}
              value={name}
              onChangeText={(value) => updateDraftField("name", value)}
              maxLength={A26_PROFILE_NAME_MAX_LENGTH}
              accessibilityHint={
                errors.name ?? t("profile.requiredUpTo120Characters")
              }
            />
            <StatusMessage message={errors.name} tone="error" />
            <Input
              editable={!locked}
              label={t("profile.yourHandle")}
              value={handle}
              onChangeText={(value) => updateDraftField("handle", value)}
              placeholder={t("profile.lettersNumbersUnderscores")}
              maxLength={A26_PROFILE_HANDLE_MAX_LENGTH}
              accessibilityHint={
                errors.handle ?? t("profile.twoTo48CharactersUseLetters")
              }
            />
            <StatusMessage message={errors.handle} tone="error" />
            <Input
              editable={!locked}
              label={t("profile.aLittleAboutYou")}
              value={bio}
              onChangeText={(value) => updateDraftField("bio", value)}
              multiline
              maxLength={A26_PROFILE_BIO_MAX_LENGTH}
              accessibilityHint={errors.bio ?? t("profile.upTo2000Characters")}
            />
            <StatusMessage message={errors.bio} tone="error" />
            <StatusMessage message={saveError} tone="error" />
            <Button
              title={t("profile.saveProfile")}
              onPress={() => void submitDraft()}
              disabled={locked}
              loading={saving}
            />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
