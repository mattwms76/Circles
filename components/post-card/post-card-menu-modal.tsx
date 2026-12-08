import { Modal, Pressable, ScrollView, View } from "react-native";
import { ScrimFill } from "../scrim-fill";
import { Heading, Button, C } from "../circles-ui";
import { ReportReasons } from "../report-reasons";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";

export function PostCardMenuModal({
  actionBusy,
  choosingReason,
  insets,
  menu,
  menuBusy,
  post,
  remove,
  removePost,
  report,
  setChoosingReason,
  setEditing,
  setMenu,
  submitReport,
  user,
}: Pick<
  PostCardModel,
  | "actionBusy"
  | "choosingReason"
  | "insets"
  | "menu"
  | "menuBusy"
  | "post"
  | "remove"
  | "removePost"
  | "report"
  | "setChoosingReason"
  | "setEditing"
  | "setMenu"
  | "submitReport"
  | "user"
>) {
  return (
    <Modal
      accessibilityLabel={t("feed.momentOptions")}
      visible={menu}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!menuBusy) {
          setChoosingReason(false);
          setMenu(false);
        }
      }}
    >
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 30,
          paddingTop: Math.max(30, insets.top + 16),
          paddingBottom: Math.max(30, insets.bottom + 16),
        }}
      >
        <ScrimFill />
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          disabled={menuBusy}
          onPress={() => {
            setChoosingReason(false);
            setMenu(false);
          }}
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
          }}
        />
        <View
          style={{
            width: "100%",
            maxWidth: 350,
            maxHeight: "100%",
            minHeight: 0,
            backgroundColor: C.paper,
            borderRadius: 20,
            overflow: "hidden",
            zIndex: 1,
          }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{ flexShrink: 1, minHeight: 0 }}
            contentContainerStyle={{ padding: 22, gap: 12 }}
          >
            <Heading
              style={{ fontSize: 18, fontWeight: "700", marginBottom: 5 }}
            >
              {t("feed.keepYourCircleKind")}
            </Heading>
            {user?.id !== post.author.id && choosingReason && (
              <ReportReasons
                targetLabel={post.author.name}
                pending={report.isPending}
                onPick={(reason) => {
                  submitReport(reason);
                  setChoosingReason(false);
                }}
                onCancel={() => setChoosingReason(false)}
              />
            )}
            {user?.id !== post.author.id && !choosingReason && (
              <Button
                title={t("feed.reportInappropriateContent")}
                icon="flag-outline"
                secondary
                disabled={actionBusy || remove.isPending}
                loading={actionBusy || report.isPending}
                onPress={() => setChoosingReason(true)}
              />
            )}
            {user?.id === post.author.id && (
              <Button
                title={t("feed.editCaption")}
                icon="create-outline"
                secondary
                disabled={actionBusy || remove.isPending}
                onPress={() => {
                  setMenu(false);
                  setEditing(true);
                }}
              />
            )}
            {user?.id === post.author.id && (
              <Button
                title={t("feed.removeMyMoment")}
                icon="trash-outline"
                secondary
                disabled={actionBusy || report.isPending}
                loading={actionBusy || remove.isPending}
                onPress={removePost}
              />
            )}
            <Button
              title={t("common.close")}
              secondary
              disabled={menuBusy}
              onPress={() => {
                setChoosingReason(false);
                setMenu(false);
              }}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
