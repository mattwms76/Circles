import { Modal, Pressable, ScrollView, View } from "react-native";
import { Heading, Button, C } from "../circles-ui";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";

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
  return (
    <Modal
      accessibilityLabel="Moment options"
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
              Keep your circle kind.
            </Heading>
            {user?.id !== post.author.id && (
              <Button
                title="Report inappropriate content"
                icon="flag-outline"
                secondary
                disabled={actionBusy || remove.isPending}
                loading={actionBusy || report.isPending}
                onPress={submitReport}
              />
            )}
            {user?.id === post.author.id && (
              <Button
                title="Remove my moment"
                icon="trash-outline"
                secondary
                disabled={actionBusy || report.isPending}
                loading={actionBusy || remove.isPending}
                onPress={removePost}
              />
            )}
            <Button
              title="Close"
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
