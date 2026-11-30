// Extracted from profile-screen.tsx so the screen file stays reviewable. Behaviour unchanged.
import { useState } from "react";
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

export function ProfileEditModal({
  profile,
  editorOuterPadding,
  topInset,
  bottomInset,
  saving,
  saveError,
  onClose,
  onSave,
  onDraftChange,
}: {
  profile: { name: string; handle: string; bio?: string | null };
  editorOuterPadding: number;
  topInset: number;
  bottomInset: number;
  saving: boolean;
  saveError: string | null;
  onClose: () => void;
  onSave: (draft: { name: string; handle: string; bio: string }) => void;
  onDraftChange: () => void;
}) {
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

  function submitDraft() {
    const draft = normalizeA26ProfileDraft({ name, handle, bio });
    const nextErrors = validateA26ProfileDraft(draft);
    setErrors(nextErrors);
    if (hasA26ProfileDraftErrors(nextErrors)) return;
    onSave(draft);
  }

  return (
    <Modal
      accessibilityLabel="Edit profile"
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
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
                Make it you.
              </Heading>
              <IconButton
                icon="close"
                label="Close profile editor"
                onPress={onClose}
              />
            </View>
            <Input
              label="YOUR NAME"
              value={name}
              onChangeText={(value) => updateDraftField("name", value)}
              maxLength={A26_PROFILE_NAME_MAX_LENGTH}
              accessibilityHint={
                errors.name ?? "Required. Up to 120 characters."
              }
            />
            <StatusMessage message={errors.name} tone="error" />
            <Input
              label="YOUR HANDLE"
              value={handle}
              onChangeText={(value) => updateDraftField("handle", value)}
              placeholder="letters, numbers, underscores"
              maxLength={A26_PROFILE_HANDLE_MAX_LENGTH}
              accessibilityHint={
                errors.handle ??
                "Two to 48 characters. Use letters, numbers, underscores, periods, or hyphens."
              }
            />
            <StatusMessage message={errors.handle} tone="error" />
            <Input
              label="A LITTLE ABOUT YOU"
              value={bio}
              onChangeText={(value) => updateDraftField("bio", value)}
              multiline
              maxLength={A26_PROFILE_BIO_MAX_LENGTH}
              accessibilityHint={errors.bio ?? "Up to 2,000 characters."}
            />
            <StatusMessage message={errors.bio} tone="error" />
            <StatusMessage message={saveError} tone="error" />
            <Button
              title="Save profile"
              onPress={submitDraft}
              loading={saving}
            />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
