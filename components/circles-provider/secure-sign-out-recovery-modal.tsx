import { useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { Heading, Button, C, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";
import { d1Copy } from "../../lib/design-d1-copy";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

type RecoveryProps = Pick<
  CirclesProviderModel,
  "insets" | "logout" | "logoutPending" | "logoutRecovery"
>;

export function SecureSignOutRecoveryModal(props: RecoveryProps) {
  // The original recovery object remains the sole blocking authority. No dismiss/bypass action.
  return props.logoutRecovery ? <RecoveryContent {...props} /> : null;
}

function RecoveryContent({ insets, logout, logoutPending }: RecoveryProps) {
  useLocale();
  const [details, setDetails] = useState(false);
  return (
    <Modal
      accessibilityLabel={t("auth.secureSignOutRecovery")}
      transparent
      visible
      animationType="fade"
      onRequestClose={() => undefined}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: "#19201B88",
          flex: 1,
          justifyContent: "center",
          paddingHorizontal: 20,
          paddingVertical: Math.max(20, insets.top + 12),
        }}
      >
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={{
            backgroundColor: C.paper,
            borderColor: C.border,
            borderRadius: 20,
            borderWidth: 1,
            maxWidth: 440,
            maxHeight: "100%",
            width: "100%",
            flexGrow: 0,
          }}
          contentContainerStyle={{ gap: 14, padding: 20 }}
        >
          <Heading style={{ fontSize: 22, fontWeight: "800" }}>
            {t("auth.signOutNeedsYourAttention")}
          </Heading>
          <StatusMessage message={d1Copy("signOutError")} tone="error" />
          <Button
            title={
              logoutPending
                ? t("auth.retryingSecureSignOut")
                : t("auth.retrySecureSignOut")
            }
            loading={logoutPending}
            disabled={logoutPending}
            onPress={() => {
              void logout().catch(() => undefined);
            }}
          />
          <Button
            title={d1Copy(details ? "hideDetails" : "details")}
            secondary
            expanded={details}
            onPress={() => setDetails(!details)}
          />
          {details && (
            <T style={{ color: C.secondary }}>{d1Copy("signOutDetails")}</T>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
