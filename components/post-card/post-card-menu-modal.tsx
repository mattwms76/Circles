import { useState } from "react";
import { ReportReasons } from "@/components/report-controls";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Heading, Button, C } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";

export function PostCardMenuModal({
  actionBusy,
  insets,
  menu,
  menuBusy,
  post,
  remove,
  removePost,
  report,
  setMenu,
  submitReport,
  user,
}: Pick<
  PostCardModel,
  | "actionBusy"
  | "insets"
  | "menu"
  | "menuBusy"
  | "post"
  | "remove"
  | "removePost"
  | "report"
  | "setMenu"
  | "submitReport"
  | "user"
>) {
  const [reportOpen, setReportOpen] = useState(false);
  const [wasVisible, setWasVisible] = useState(menu);
  if (wasVisible !== menu) {
    setWasVisible(menu);
    setReportOpen(false);
  }
  return (
    <Modal
      accessibilityLabel={t("feed.momentOptions")}
      visible={menu}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!menuBusy) setMenu(false);
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "#19201B88",
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 30,
          paddingTop: Math.max(30, insets.top + 16),
          paddingBottom: Math.max(30, insets.bottom + 16),
        }}
      >
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          disabled={menuBusy}
          onPress={() => setMenu(false)}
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
            {user?.id !== post.author.id && !reportOpen && (
              <Button
                title={t("feed.reportInappropriateContent")}
                icon="flag-outline"
                secondary
                disabled={actionBusy || remove.isPending}
                loading={actionBusy || report.isPending}
                onPress={() => setReportOpen(true)}
              />
            )}
            {reportOpen && !actionBusy && (
              <ReportReasons
                targetLabel={t("feed.thisMoment")}
                pending={report.isPending}
                onPick={submitReport}
                onCancel={() => setReportOpen(false)}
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
              onPress={() => setMenu(false)}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
