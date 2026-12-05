import { SPACE } from "../../lib/ui-scales";
import { ScreenMetadata } from "@/components/screen-metadata";
import {
  Modal,
  KeyboardAvoidingView,
  ScrollView,
  View,
  Platform,
} from "react-native";
import { createRootSafeAreaInsets } from "@/lib/create-layout";
import {
  Button,
  Heading,
  C,
  Empty,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { CreateHeader } from "./create-header";
import { CreateModePicker } from "./create-mode-picker";
import { CreateAvailabilityNotices } from "./create-availability-notices";
import { CreateProfileRow } from "./create-profile-row";
import { CreateTextFields } from "./create-text-fields";
import { CreateCircleSettings } from "./create-circle-settings";
import { CreateMediaSection } from "./create-media-section";
import { CreateLiveNotice } from "./create-live-notice";
import { CreatePublishActions } from "./create-publish-actions";
import { CreateRecorderModal } from "./create-recorder-modal";
import { QueueTextButton } from "../text-outbox-controls";
import { t } from "../../lib/i18n";
import { designD2Copy as copy } from "../../lib/design-d2-copy";

export function CreateScreenView({
  acceptRecording,
  asset,
  authPresentation,
  authenticated,
  canReconcileStory,
  canReconcilePost,
  queuePost,
  category,
  changeCategory,
  changeCircleId,
  changeName,
  changePrivacy,
  circleId,
  circles,
  clearSelectedMedia,
  closeRecorder,
  creationIssue,
  currentProfile,
  draftEditingLocked,
  foreground,
  insets,
  isDraftLocked,
  isPublishing,
  maxUploadMb,
  mode,
  name,
  pickMedia,
  platformStatus,
  privacy,
  publicationIssue,
  publicationStatus,
  publish,
  publishStage,
  publishUncertain,
  recipient,
  recipientAllowsPublish,
  recipientCanRetry,
  recordVideo,
  recordedDraft,
  recorderScope,
  recorderVisible,
  refresh,
  retakeRecordedVideo,
  requestClose,
  discardVisible,
  keepEditing,
  discardDraft,
  pendingMode,
  keepMode,
  discardMediaAndChangeMode,
  selectMode,
  setText,
  showLogin,
  storiesStatus,
  storyIssue,
  text,
  user,
  visibleCircles,
  visiblePublishError,
}: Pick<
  CreateComposer,
  | "acceptRecording"
  | "asset"
  | "authPresentation"
  | "authenticated"
  | "canReconcileStory"
  | "canReconcilePost"
  | "queuePost"
  | "category"
  | "changeCategory"
  | "changeCircleId"
  | "changeName"
  | "changePrivacy"
  | "circleId"
  | "circles"
  | "clearSelectedMedia"
  | "closeRecorder"
  | "creationIssue"
  | "currentProfile"
  | "draftEditingLocked"
  | "foreground"
  | "insets"
  | "isDraftLocked"
  | "isPublishing"
  | "maxUploadMb"
  | "mode"
  | "name"
  | "pickMedia"
  | "platformStatus"
  | "privacy"
  | "publicationIssue"
  | "publicationStatus"
  | "publish"
  | "publishStage"
  | "publishUncertain"
  | "recipient"
  | "recipientAllowsPublish"
  | "recipientCanRetry"
  | "recordVideo"
  | "recordedDraft"
  | "recorderScope"
  | "recorderVisible"
  | "refresh"
  | "retakeRecordedVideo"
  | "requestClose"
  | "discardVisible"
  | "keepEditing"
  | "discardDraft"
  | "pendingMode"
  | "keepMode"
  | "discardMediaAndChangeMode"
  | "selectMode"
  | "setText"
  | "showLogin"
  | "storiesStatus"
  | "storyIssue"
  | "text"
  | "user"
  | "visibleCircles"
  | "visiblePublishError"
>) {
  return (
    <View
      style={[
        { flex: 1, backgroundColor: C.bg },
        createRootSafeAreaInsets(insets),
      ]}
    >
      <ScreenMetadata
        title={
          mode === "circle"
            ? t("create.createACircle")
            : mode === "live"
              ? t("create.startALiveConversation")
              : mode === "story"
                ? t("create.shareAStory")
                : t("common.shareAMoment")
        }
      />
      <CreateHeader
        draftEditingLocked={draftEditingLocked}
        isDraftLocked={isDraftLocked}
        requestClose={requestClose}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{
            paddingHorizontal: SPACE[20],
            paddingTop: SPACE[20],
            maxWidth: 620,
            width: "100%",
            alignSelf: "center",
            gap: SPACE[20],
            paddingBottom: insets.bottom + 30,
          }}
        >
          <T style={s.eyebrow}>{t("create.makeALittleConnection")}</T>
          <Heading style={s.title}>
            {mode === "circle"
              ? t("create.bringYourPeopleTogether")
              : mode === "live"
                ? t("create.aMomentInRealTime")
                : mode === "story"
                  ? t("create.aLittleOfYourDay")
                  : t("create.whatsYourWorldToday")}
          </Heading>
          <CreateModePicker
            isDraftLocked={isDraftLocked}
            mode={mode}
            selectMode={selectMode}
          />
          <CreateAvailabilityNotices
            authenticated={authenticated}
            creationIssue={creationIssue}
            isDraftLocked={isDraftLocked}
            isPublishing={isPublishing}
            platformStatus={platformStatus}
            publicationIssue={publicationIssue}
            publicationStatus={publicationStatus}
            storiesStatus={storiesStatus}
            storyIssue={storyIssue}
          />
          {authPresentation === "checking" ? (
            <Loading />
          ) : authPresentation === "error" ? (
            <Empty
              headingLevel={2}
              icon="person-outline"
              title={t("common.weCouldntConfirmYourSignIn")}
              text={t("common.checkYourConnectionAndTryAgain")}
              action={t("common.tryAgain")}
              onAction={() => void refresh()}
            />
          ) : authPresentation === "guest" || !user ? (
            <Empty
              headingLevel={2}
              icon="person-outline"
              title={t("create.makeYourselfAtHome")}
              text={t("create.signInToShareSomethingCreate")}
              action={t("common.signIn")}
              onAction={showLogin}
            />
          ) : (
            <>
              <CreateProfileRow currentProfile={currentProfile} user={user} />
              <CreateTextFields
                changeName={changeName}
                isDraftLocked={isDraftLocked}
                mode={mode}
                name={name}
                setText={setText}
                text={text}
              />
              <CreateCircleSettings
                category={category}
                changeCategory={changeCategory}
                changeCircleId={changeCircleId}
                changePrivacy={changePrivacy}
                circleId={circleId}
                circles={circles}
                isDraftLocked={isDraftLocked}
                isPublishing={isPublishing}
                mode={mode}
                privacy={privacy}
                recipient={recipient}
                recipientCanRetry={recipientCanRetry}
                visibleCircles={visibleCircles}
              />
              <CreateMediaSection
                asset={asset}
                clearSelectedMedia={clearSelectedMedia}
                creationIssue={creationIssue}
                draftEditingLocked={draftEditingLocked}
                foreground={foreground}
                isDraftLocked={isDraftLocked}
                maxUploadMb={maxUploadMb}
                mode={mode}
                pickMedia={pickMedia}
                recordVideo={recordVideo}
                recordedDraft={recordedDraft}
                recorderScope={recorderScope}
                retakeRecordedVideo={retakeRecordedVideo}
              />
              <CreateLiveNotice mode={mode} />
              {mode === "post" && (
                <QueueTextButton
                  onQueue={queuePost}
                  disabled={
                    !!asset ||
                    isPublishing ||
                    !text.trim() ||
                    text.trim().length > 5_000
                  }
                />
              )}
              <CreatePublishActions
                canReconcileStory={canReconcileStory || canReconcilePost}
                creationIssue={creationIssue}
                isPublishing={isPublishing}
                mode={mode}
                publicationIssue={publicationIssue}
                publish={publish}
                publishStage={publishStage}
                publishUncertain={publishUncertain}
                recipientAllowsPublish={recipientAllowsPublish}
                storyIssue={storyIssue}
                visiblePublishError={visiblePublishError}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {(discardVisible || pendingMode !== null) && (
        <Modal
          transparent
          animationType="fade"
          visible
          onRequestClose={discardVisible ? keepEditing : keepMode}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              padding: SPACE[20],
              backgroundColor: "rgba(40,49,38,0.35)",
            }}
          >
            <View
              style={[
                s.card,
                {
                  padding: SPACE[20],
                  gap: SPACE[16],
                  maxWidth: 620,
                  width: "100%",
                  alignSelf: "center",
                },
              ]}
              accessibilityViewIsModal
            >
              <Heading level={2}>
                {copy(discardVisible ? "discardTitle" : "modeTitle")}
              </Heading>
              <T>{copy(discardVisible ? "discardBody" : "modeBody")}</T>
              <Button
                title={copy("keepEditing")}
                secondary
                onPress={discardVisible ? keepEditing : keepMode}
              />
              <Button
                title={copy(discardVisible ? "discard" : "discardMedia")}
                disabled={isDraftLocked}
                onPress={
                  discardVisible ? discardDraft : discardMediaAndChangeMode
                }
              />
            </View>
          </View>
        </Modal>
      )}
      <CreateRecorderModal
        acceptRecording={acceptRecording}
        closeRecorder={closeRecorder}
        insets={insets}
        maxUploadMb={maxUploadMb}
        recorderScope={recorderScope}
        recorderVisible={recorderVisible}
      />
    </View>
  );
}
