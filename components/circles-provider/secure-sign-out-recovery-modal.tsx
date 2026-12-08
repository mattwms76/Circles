import { Modal, View } from "react-native";
import { ScrimFill } from "../scrim-fill";
import { Heading, Button, C, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";
import { t } from "../../lib/i18n";

export function SecureSignOutRecoveryModal({
  insets,
  logout,
  logoutPending,
  logoutRecovery,
}: Pick<
  CirclesProviderModel,
  "insets" | "logout" | "logoutPending" | "logoutRecovery"
>) {
  return (
    <>
      {!!logoutRecovery && (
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
              flex: 1,
              justifyContent: "center",
              paddingHorizontal: 20,
              paddingVertical: Math.max(20, insets.top + 12),
            }}
          >
            <ScrimFill />
            <View
              style={{
                backgroundColor: C.paper,
                borderColor: C.border,
                borderRadius: 20,
                borderWidth: 1,
                gap: 14,
                maxWidth: 440,
                padding: 20,
                width: "100%",
              }}
            >
              <Heading style={{ fontSize: 22, fontWeight: "800" }}>
                {t("auth.signOutNeedsYourAttention")}
              </Heading>
              <StatusMessage message={logoutRecovery.message} tone="error" />
              <View style={{ gap: 5 }}>
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  {logoutRecovery.remoteStatus}
                </T>
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  {logoutRecovery.localCredentialStatus}
                </T>
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  {logoutRecovery.privateImageCacheStatus}
                </T>
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  {logoutRecovery.protectedNavigationStatus}
                </T>
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  {logoutRecovery.credentialAdmissionStatus}
                </T>
              </View>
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
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
